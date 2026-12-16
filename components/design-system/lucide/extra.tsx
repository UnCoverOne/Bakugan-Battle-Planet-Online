// Exact glyph geometry from Lucide 0.468.0. See THIRD-PARTY-NOTICES.md.
export const extraGlyphs = {
  "zap": <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46L12.06 8.7A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.07A1 1 0 0 0 11 14z"/>,
  "loader-circle": <path d="M21 12a9 9 0 1 1-9-9"/>,
  "circle-help": <><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></>,
  "circle-slash": <><circle cx="12" cy="12" r="10"/><path d="m9 15 6-6"/></>,
  "sparkles": <><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063L2 12l6.5-2.063A2 2 0 0 0 9.937 8.5L12 2l2.063 6.5A2 2 0 0 0 15.5 9.937L22 12l-6.5 2.063a2 2 0 0 0-1.437 1.437L12 22z"/><path d="M5 3v4M3 5h4M19 13v4M17 15h4"/></>,
  "star": <path d="M11.5 2.5a.6.6 0 0 1 1 0l2.8 5.7 6.3.9a.6.6 0 0 1 .3 1l-4.5 4.4 1.1 6.2a.6.6 0 0 1-.9.6L12 18.4l-5.6 2.9a.6.6 0 0 1-.9-.6l1.1-6.2-4.5-4.4a.6.6 0 0 1 .3-1l6.3-.9z"/>,

  // upstream blob 433ded3fcc5f7bd2b6a59356c6ffe8eceac6b7e3
  "arrow-right": <><path d="M5 12h14" />
  <path d="m12 5 7 7-7 7" /></>,
  // upstream blob 93bdeea23865b4b238dd3038414160949a10f925
  "arrow-up-right": <><path d="M7 7h10v10" />
  <path d="M7 17 17 7" /></>,
  // upstream blob 50a81cb370d77bccdab4e91c1aeff36b763cdfbf
  "arrow-up": <><path d="m5 12 7-7 7 7" />
  <path d="M12 19V5" /></>,
  // upstream blob 3244b63e3147e5e8b359f20458106bc74572d331
  "arrow-down": <><path d="M12 5v14" />
  <path d="m19 12-7 7-7-7" /></>,
  // upstream blob adc513ca9af78987ebb6665a7c9998ea2ec39863
  "filter": <><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></>,
  // upstream blob 5227939068ebaf76768cf348c04dd6c3db281a7d
  "file-text": <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
  <path d="M14 2v4a2 2 0 0 0 2 2h4" />
  <path d="M10 9H8" />
  <path d="M16 13H8" />
  <path d="M16 17H8" /></>,
  // upstream blob c5ccf7f12b19ca32eeec0fb8913d34bfc4562db1
  "scroll-text": <><path d="M15 12h-5" />
  <path d="M15 8h-5" />
  <path d="M19 17V5a2 2 0 0 0-2-2H4" />
  <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" /></>,
  // upstream blob c8d788034d1d5785e72fa44aa7d764cda78ad75c
  "waypoints": <><circle cx="12" cy="4.5" r="2.5" />
  <path d="m10.2 6.3-3.9 3.9" />
  <circle cx="4.5" cy="12" r="2.5" />
  <path d="M7 12h10" />
  <circle cx="19.5" cy="12" r="2.5" />
  <path d="m13.8 17.7 3.9-3.9" />
  <circle cx="12" cy="19.5" r="2.5" /></>,
  // upstream blob ac82a89c6e29faadb93bdcbe39792a00b75fbba1
  "book-open-text": <><path d="M12 7v14" />
  <path d="M16 12h2" />
  <path d="M16 8h2" />
  <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
  <path d="M6 12h2" />
  <path d="M6 8h2" /></>,
  // upstream blob 9b8c5009a15850d81204da33cf94434c1fa6ee1f
  "pause": <><rect x="14" y="4" width="4" height="16" rx="1" />
  <rect x="6" y="4" width="4" height="16" rx="1" /></>,
  // upstream blob fe9c21037da3ec30926c2b925c25e7e1f3855979
  "skip-back": <><polygon points="19 20 9 12 19 4 19 20" />
  <line x1="5" x2="5" y1="19" y2="5" /></>,
  // upstream blob 25d67db5fff3fd0cf3b1e4e4edd627624812583a
  "skip-forward": <><polygon points="5 4 15 12 5 20 5 4" />
  <line x1="19" x2="19" y1="5" y2="19" /></>,
  // upstream blob 60b14a92637327f1c3e223554336573d6c7e49c0
  "step-back": <><line x1="18" x2="18" y1="20" y2="4" />
  <polygon points="14,20 4,12 14,4" /></>,
  // upstream blob 01f626166c6fbd5c90a9e04d96198fdc5ae855a7
  "step-forward": <><line x1="6" x2="6" y1="4" y2="20" />
  <polygon points="10,4 20,12 10,20" /></>,
  // upstream blob b011f77212616bf402f6b7686ce8476f28b0edd2
  "chevron-up": <><path d="m18 15-6-6-6 6" /></>,
  // upstream blob ad15ed11e69d27736cd4085a36e08d34e2f46398
  "gift": <><rect x="3" y="8" width="18" height="4" rx="1" />
  <path d="M12 8v13" />
  <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
  <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" /></>,
  // upstream blob 273dac52b9a6a5e79c90267d09ba72464832a8de
  "bot-off": <><path d="M13.67 8H18a2 2 0 0 1 2 2v4.33" />
  <path d="M2 14h2" />
  <path d="M20 14h2" />
  <path d="M22 22 2 2" />
  <path d="M8 8H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 1.414-.586" />
  <path d="M9 13v2" />
  <path d="M9.67 4H12v2.33" /></>,
};
