const fs = require('fs');

let css = fs.readFileSync('app/style_original.css', 'utf8');

const newRoot = `
:root {
  --num-font: 'IBM Plex Mono', 'Syne', monospace;
  --trans: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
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

// 1. Inject global variables and the new clinicred theme
css = css.replace(':root{--accent:#2563eb', newRoot + '\n:root{--accent:#2563eb');

// 2. Enhance generic font rendering
css = css.replace('body{font-family:\'Plus Jakarta Sans\',sans-serif;', 
  'body{font-family:\'Plus Jakarta Sans\',sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; ');

// 3. Focus styling for accessibility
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

// REWRITE SPECIFIC BLOCKS rather than blind replace:
// Increase padding/radius on buttons, cards, inputs.

// Buttons
css = css.replace(
  /\.btn\{padding:7px 13px;border-radius:7px;[^\}]*\}/g,
  ".btn{padding:8px 16px;border-radius:var(--rad-sm);border:none;font-family:'Plus Jakarta Sans',sans-serif;font-weight:600;font-size:12.5px;cursor:pointer;transition:var(--trans);}"
);

// Cards
css = css.replace(
  /\.pcard\{background:var\(--card\);border:1\.5px solid var\(--border\);border-radius:10px;padding:14px 13px 12px;cursor:pointer;transition:all \.14s;position:relative;box-shadow:var\(--sshadow\);\}/g,
  ".pcard{background:var(--card);border:1.5px solid var(--border);border-radius:var(--rad);padding:14px;cursor:pointer;transition:var(--trans);position:relative;box-shadow:var(--sshadow);}"
);
css = css.replace(
  /\.pcard:hover\{border-color:var\(--accent\);transform:translateY\(-2px\);box-shadow:var\(--shadow\);\}/g,
  ".pcard:hover{border-color:var(--accent);transform:translateY(-3px);box-shadow:var(--shadow);}"
);

// Inputs
css = css.replace(
  /input,select,textarea\{background:var\(--surface2\);border:1\.5px solid var\(--border\);border-radius:7px;padding:8px 10px;[^\}]*\}/g,
  "input,select,textarea{background:var(--surface2);border:1.5px solid var(--border);border-radius:var(--rad-sm);padding:10px 12px;color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;outline:none;transition:border-color .2s;}"
);
css = css.replace(
  /\.sinput\{width:100%;background:var\(--surface2\);border:1\.5px solid var\(--border\);border-radius:8px;padding:7px 11px 7px 30px;[^\}]*\}/g,
  ".sinput{width:100%;background:var(--surface2);border:1.5px solid var(--border);border-radius:var(--rad-sm);padding:9px 12px 9px 34px;color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;outline:none;transition:var(--trans);}"
);

// Search wrapper SVG adjust
css = css.replace(
  /\.swrap svg\{position:absolute;left:10px;top:50%;transform:translateY\(-50%\);width:13px;height:13px;color:var\(--muted\);pointer-events:none;\}/g,
  ".swrap svg{position:absolute;left:13px;top:50%;transform:translateY(-50%);width:14px;height:14px;color:var(--muted);pointer-events:none;}"
);

// Sidebar items
css = css.replace(
  /\.nav-item\{display:flex;align-items:center;gap:9px;padding:8px 9px;border-radius:7px;cursor:pointer;font-size:12\.5px;font-weight:500;color:var\(--sidebar-muted,\(var\(--muted\)\)\);transition:all \.12s;margin-bottom:1px;user-select:none;\}/g,
  ".nav-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--rad-sm);cursor:pointer;font-size:13px;font-weight:500;color:var(--sidebar-muted,var(--muted));transition:var(--trans);margin-bottom:2px;user-select:none;}"
);

// Modal Backdrop
css = css.replace(
  /backdrop-filter:blur\(5px\);/g,
  "backdrop-filter:blur(8px); background:rgba(15,23,42,0.4);"
);

fs.writeFileSync('app/theme.css', css);
console.log("Safe theme generated.");
