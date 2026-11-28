const fs = require('fs');

let css = fs.readFileSync('app/style_original.css', 'utf8');

// 1. Inject global variables and the new clinicred theme
const newRoot = `
:root {
  --num-font: 'IBM Plex Mono', 'Syne', monospace;
  --trans: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  --rad: 14px;
  --rad-sm: 8px;
  --shadow: 0 10px 25px rgba(0,0,0,0.08), 0 4px 10px rgba(0,0,0,0.03);
  --sshadow: 0 2px 8px rgba(0,0,0,0.04);
}

:root[data-theme="clinicred"] {
  --bg: #f8fafc;
  --surface: #ffffff;
  --surface2: #f1f5f9;
  --border: #e2e8f0;
  --accent: #e11d48;
  --accent2: #be123c;
  --accentbg: rgba(225,29,72,0.08);
  --danger: #dc2626;
  --warn: #d97706;
  --success: #059669;
  --text: #0f172a;
  --muted: #64748b;
  --card: #ffffff;
  --lblend: multiply;
  --sidebar-bg: #ffffff;
  --sidebar-text: #0f172a;
  --sidebar-muted: #64748b;
  --sidebar-border: #e2e8f0;
  --sidebar-active-bg: rgba(225,29,72,0.1);
  --sidebar-active-color: #e11d48;
  --sidebar-hover: #f1f5f9;
}
`;

// Replace the start of themes with our new structure
css = css.replace(':root{--accent:#2563eb', newRoot + '\n:root{--accent:#2563eb');

// 2. Enhance generic font rendering and focus styles
css = css.replace('body{font-family:\'Plus Jakarta Sans\',sans-serif;', 
  'body{font-family:\'Plus Jakarta Sans\',sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; ');

// 3. Make all transitions smoother
css = css.replace(/transition:.*?\.12s/g, 'transition: var(--trans)');
css = css.replace(/transition:.*?\.14s/g, 'transition: var(--trans)');
css = css.replace(/transition:.*?\.18s/g, 'transition: var(--trans)');
css = css.replace(/transition:.*?\.15s/g, 'transition: var(--trans)');
css = css.replace(/transition:.*?\.2s/g, 'transition: var(--trans)');
css = css.replace(/transition:.*?\.1s/g, 'transition: var(--trans)');

// Make borders consistently rounded
css = css.replace(/border-radius:.*?7px/g, 'border-radius: var(--rad-sm)');
css = css.replace(/border-radius:.*?6px/g, 'border-radius: var(--rad-sm)');
css = css.replace(/border-radius:.*?8px/g, 'border-radius: var(--rad-sm)');
css = css.replace(/border-radius:.*?10px/g, 'border-radius: var(--rad)');
css = css.replace(/border-radius:.*?12px/g, 'border-radius: var(--rad)');
css = css.replace(/border-radius:.*?14px/g, 'border-radius: var(--rad)');

// Add focus rings for accessibility to all buttons, inputs, selects, textareas
const focusRingCss = `
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, .nav-item:focus-visible, .pcard:focus-visible, .tab-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.4);
}
[data-theme="clinicred"] button:focus-visible, [data-theme="clinicred"] input:focus-visible, [data-theme="clinicred"] select:focus-visible, [data-theme="clinicred"] textarea:focus-visible, [data-theme="clinicred"] .nav-item:focus-visible, [data-theme="clinicred"] .pcard:focus-visible {
  box-shadow: 0 0 0 3px rgba(225, 29, 72, 0.4);
}
`;
css = focusRingCss + css;

// Enhance grid cards for dynamic interaction
css = css.replace('.pcard:hover{border-color:var(--accent);transform:translateY(-2px);box-shadow:var(--shadow);}', 
  '.pcard:hover{border-color:var(--accent);transform:translateY(-4px);box-shadow:var(--shadow);}');

// Modern modal backdrop filter
css = css.replace('backdrop-filter:blur(5px);', 'backdrop-filter:blur(12px); background:rgba(15,23,42,0.4);');

// Enhance sidebar
css = css.replace('.nav-item.active{background:var(--sidebar-active-bg,var(--accentbg));color:var(--sidebar-active-color,var(--accent));font-weight:600;}',
  '.nav-item.active{background:var(--sidebar-active-bg,var(--accentbg));color:var(--sidebar-active-color,var(--accent));font-weight:700; position:relative;} .nav-item.active::before { content:""; position:absolute; left:0; top:10%; height:80%; width:3px; background:var(--sidebar-active-color,var(--accent)); border-radius:0 4px 4px 0; }');

// Make topbar cleaner
css = css.replace('.topbar{', '.topbar{box-shadow: 0 1px 2px rgba(0,0,0,0.03); z-index:20; ');

// Enhanced Scrollbar
css = css.replace('::-webkit-scrollbar{width:4px;height:4px;}', '::-webkit-scrollbar{width:6px;height:6px;}');
css = css.replace('::-webkit-scrollbar-thumb{background:var(--border);border-radius:10px;}', '::-webkit-scrollbar-thumb{background:var(--muted);border-radius:10px; opacity:0.5;}');

// Save the new theme
fs.writeFileSync('app/theme.css', css);

console.log("theme.css generated successfully.");
