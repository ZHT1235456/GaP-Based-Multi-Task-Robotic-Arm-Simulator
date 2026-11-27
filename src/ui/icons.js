const paths = {
  step: '<path d="m5 5 10 7-10 7zM19 5v14"/>',
  fold: '<path d="m3 17 9-11 9 11-9 4zM3 17l9-3 9 3m-9-3V6"/>',
  arm: '<path d="M3 20h5m-3-2 4-9 7-4 4 7m-2-1-2 4 2 2m2-6 3 2-1 3"/><circle cx="9" cy="9" r="2"/><circle cx="16" cy="5" r="2"/>',
  desk: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3m-8-9h16"/>',
  history: '<path d="M3 10a9 9 0 1 1 1.6 7M3 5v5h5m4-3v5l3 2"/>',
  window: '<rect x="3" y="6" width="15" height="14" rx="1.6"/><path d="M7 3h14v14M3 10h15"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  cube: '<path d="m12 2 8.7 5v10L12 22l-8.7-5V7zM3.3 7l8.7 5 8.7-5M12 12v10"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5m-18 4 9 5 9-5"/>',
  top: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 9v11"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r=".8"/><circle cx="16" cy="8" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="8" cy="16" r=".8"/><circle cx="16" cy="16" r=".8"/>',
  shuffle: '<path d="M3 6h3c4 0 7 12 11 12h4m-4-4 4 4-4 4M3 18h3c1.6 0 3.2-1.7 4.7-4.1m2.7-4C14.6 7.7 15.9 6 18 6h3m-4-4 4 4-4 4"/>',
  graph: '<rect x="9" y="2.5" width="6" height="5" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/><path d="M12 8v4m-7 4v-4h14v4"/>',
  scan: '<path d="M9 3H4a1 1 0 0 0-1 1v5m12-6h5a1 1 0 0 1 1 1v5M3 15v5l1 1h5m12-6v5l-1 1h-5M7 12h10"/><circle cx="12" cy="12" r="3"/>',
  route: '<circle cx="5" cy="17" r="2.5"/><circle cx="19" cy="6" r="2.5"/><path d="M7.5 17h8a3 3 0 0 0 0-6h-7a2.5 2.5 0 0 1 0-5h8"/>',
  grip: '<path d="M10 3h4v5h-4zM6 8h12v4H6zM7 12l-2 5 4 3m8-8 2 5-4 3"/>',
  box: '<path d="m3 8 9-5 9 5-9 5zM3 8v10l9 4 9-4V8m-9 5v9"/><path d="m8 6 8 5"/>',
  checkBox: '<path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9m-6 7 4 4L22 4"/>',
  retry: '<path d="M4 11a8 8 0 1 1 1 6M3 5v6h6"/>',
  play: '<path d="m7 4 13 8-13 8z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3.8"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  target: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  terminal: '<path d="m4 6 6 6-6 6m9 0h7"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>', next: '<path d="m9 5 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  chart: '<path d="M3 3v18h18M7 16v-4m5 4V7m5 9v-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.4"/>',
  seed: '<path d="M9 3 6 21M17 3l-3 18M3 9h18M2 15h18"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v6c0 4-3 7-7 7-2.5 0-4-1.3-6-3l-3-4a1.6 1.6 0 0 1 2.3-2z"/>',
}

export function icon(name, size = 18) {
  return '<svg aria-hidden="true" class="icon" width="'+size+'" height="'+size
    +'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
    + paths[name] + '</svg>'
}
