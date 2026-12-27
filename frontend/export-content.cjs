// Writes content.json for `manage.py import_content` from the bundled portfolio.ts (portfolio.cjs).
// Run by deploy/load-content.sh; see README, "Editing content".
const { FRAGMENTS_TO_UNLOCK, profile, siteText, worlds, projects, skills, experience, sideProjects, comet } = require('./portfolio.cjs');
const content = { profile, siteText, worlds, projects, skills, experience, sideProjects, comet, fragmentsToUnlock: FRAGMENTS_TO_UNLOCK };
require('fs').writeFileSync('content.json', JSON.stringify(content));
