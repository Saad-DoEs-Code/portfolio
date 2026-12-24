"""Fetches a public web page for the scraper demo, refusing anything that points inside the network."""
from __future__ import annotations

import ipaddress
import socket
import time
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup
from django.conf import settings
from requests.adapters import HTTPAdapter

USER_AGENT = "OrbitalPortfolioScraperDemo/1.0 (+portfolio demo)"
MAX_REDIRECTS = 3
TEXT_LIMIT = 20_000


class ScrapeError(Exception):
    pass


def is_public_address(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return addr.is_global and not (addr.is_multicast or addr.is_reserved)


def validate_url(url: str) -> tuple[str, str]:
    """Only http(s) to hosts that resolve exclusively to public addresses.

    Returns the normalised URL and the checked address to connect to.
    """
    url = url.strip()
    if "://" not in url:
        url = "https://" + url
    parts = urlsplit(url)
    if parts.scheme not in {"http", "https"}:
        raise ScrapeError("Only http and https links are allowed.")
    if not parts.hostname:
        raise ScrapeError("That does not look like a web address.")
    if parts.username or parts.password:
        raise ScrapeError("Links with credentials are not allowed.")
    if parts.port not in (None, 80, 443):
        raise ScrapeError("Only standard web ports are allowed.")
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise ScrapeError("Could not find that website.") from exc
    addresses = sorted({info[4][0] for info in infos})
    if not addresses or not all(is_public_address(a) for a in addresses):
        raise ScrapeError("That address points to a private network and is blocked.")
    return url, addresses[0]


class PinnedAdapter(HTTPAdapter):
    """Connects to an address that was already checked instead of resolving the host again.

    Without this, a hostile DNS server could answer the check with a public address and the real
    request with 127.0.0.1 (DNS rebinding). TLS still verifies the certificate against the hostname.
    """

    def __init__(self, hostname: str, ip: str):
        self.hostname = hostname
        self.ip = ip
        super().__init__(max_retries=0)

    def get_connection_with_tls_context(self, request, verify, proxies=None, cert=None):
        parts = urlsplit(request.url)
        port = parts.port or (443 if parts.scheme == "https" else 80)
        pool_kwargs = {"server_hostname": self.hostname, "assert_hostname": self.hostname} if parts.scheme == "https" else {}
        return self.poolmanager.connection_from_host(self.ip, port=port, scheme=parts.scheme, pool_kwargs=pool_kwargs)

    def send(self, request, **kwargs):
        # The pool host is the IP, so name the real site explicitly.
        request.headers["Host"] = urlsplit(request.url).netloc
        return super().send(request, **kwargs)


def _session_for(url: str, ip: str) -> requests.Session:
    session = requests.Session()
    session.trust_env = False  # never route through proxies from the environment
    parts = urlsplit(url)
    adapter = PinnedAdapter(parts.hostname or "", ip)
    session.mount("http://", adapter)
    session.mount("https://", adapter)
    return session


@dataclass
class Page:
    url: str
    title: str = ""
    description: str = ""
    headings: list[str] = field(default_factory=list)
    links: list[dict] = field(default_factory=list)
    link_count: int = 0
    word_count: int = 0
    text: str = ""
    truncated: bool = False

    def summary_dict(self) -> dict:
        return {
            "url": self.url,
            "title": self.title,
            "description": self.description,
            "headings": self.headings[:12],
            "links": self.links[:10],
            "linkCount": self.link_count,
            "wordCount": self.word_count,
            "truncated": self.truncated,
        }


def fetch(url: str) -> Page:
    current, ip = validate_url(url)
    # The per-read timeout alone would let a slow site drip a page for minutes.
    deadline = time.monotonic() + settings.SCRAPER_TIMEOUT_SECONDS * 2
    for _ in range(MAX_REDIRECTS + 1):
        session = _session_for(current, ip)
        try:
            resp = session.get(
                current,
                headers={"User-Agent": USER_AGENT, "Accept": "text/html,text/plain;q=0.9"},
                timeout=settings.SCRAPER_TIMEOUT_SECONDS,
                allow_redirects=False,
                stream=True,
            )
        except requests.RequestException as exc:
            raise ScrapeError("Could not load that page.") from exc
        if resp.is_redirect:
            location = resp.headers.get("Location", "")
            resp.close()
            current, ip = validate_url(urljoin(current, location))
            continue
        break
    else:
        raise ScrapeError("Too many redirects.")

    with resp:
        if resp.status_code >= 400:
            raise ScrapeError(f"The site answered with HTTP {resp.status_code}.")
        ctype = resp.headers.get("Content-Type", "")
        if not any(t in ctype for t in ("text/html", "text/plain", "application/xhtml")):
            raise ScrapeError("That link is not a web page.")
        body = bytearray()
        for chunk in resp.iter_content(64 * 1024):
            body.extend(chunk)
            if len(body) > settings.SCRAPER_MAX_BYTES:
                raise ScrapeError("That page is too large for this demo.")
            if time.monotonic() > deadline:
                raise ScrapeError("That page took too long to load.")
        html = body.decode(resp.encoding or "utf-8", errors="replace")

    return parse(current, html)


def parse(url: str, html: str) -> Page:
    soup = BeautifulSoup(html, "html.parser")
    page = Page(url=url)
    page.title = (soup.title.string or "").strip() if soup.title and soup.title.string else ""
    meta = soup.find("meta", attrs={"name": "description"}) or soup.find("meta", attrs={"property": "og:description"})
    if meta and meta.get("content"):
        page.description = meta["content"].strip()[:400]
    page.headings = [h.get_text(" ", strip=True)[:140] for h in soup.find_all(["h1", "h2", "h3"]) if h.get_text(strip=True)]
    anchors = soup.find_all("a", href=True)
    page.link_count = len(anchors)
    seen = set()
    for a in anchors:
        href = urljoin(url, a["href"])
        label = a.get_text(" ", strip=True)[:80]
        if href.startswith("http") and label and href not in seen:
            seen.add(href)
            page.links.append({"href": href, "text": label})
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "form", "iframe"]):
        tag.decompose()
    text = " ".join(soup.get_text(" ", strip=True).split())
    page.word_count = len(text.split())
    if len(text) > TEXT_LIMIT:
        text, page.truncated = text[:TEXT_LIMIT], True
    page.text = text
    return page
