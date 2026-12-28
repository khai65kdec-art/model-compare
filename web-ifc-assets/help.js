// Model Compare - Help: the steps of the page in a few lines, and its keyboard shortcuts.

const GUIDE = 'https://github.com/khai65kdec-art/model-compare/blob/HEAD/docs/';

const PAGES = {
  compare: {
    title: 'Compare and View',
    steps: [
      ['Compare two versions of a Revit model', [
        'Click <b>Snapshots</b>. Click <b>Take snapshot now</b> to keep the model as it is today.',
        'After changes in Revit, take a snapshot again.',
        'Choose the model and click <b>Latest vs previous</b>, then <b>Compare</b>.',
        'Click a change in the list. The old shape is red, the new one has the colour of its change.',
        'Click <b>Jump to Revit</b> to see the same place in Revit.',
        'Tick what you have checked, or press <kbd>R</kbd>.'
      ]],
      ['Look at one model, or at all models together', ['Click <b>View</b>, then <b>Snapshots</b>.', 'Open one version, or click <b>Open ... together</b>.']],
      ['Find things', [
        'A counter above the list (Added, Deleted...) shows only that kind. Click it again to see all changes.',
        '<b>Filter</b> above the list switches models, disciplines and levels off. The tab <b>Filters</b> has rules, for example Category = Doors.',
        '<b>Locations</b> groups the changes that are close together.',
        '<b>Measure</b>: click it, then the start point (blue) and the end point (red). Corners and edges catch the mouse. Measure as often as you like, <kbd>Esc</kbd> stops. To remove one, hold the mouse on its length and click ✕.'
      ]]
    ],
    keys: [['↓ or N', 'Next change or element'], ['↑ or P', 'Previous'], ['R', 'Tick as reviewed, go to the next change'], ['J', 'Jump to Revit'], ['F', 'Zoom to what is selected'],
      ['H', 'Hide or show both panels'], ['Ctrl + Z, Ctrl + Y', 'Undo, redo'], ['Enter', 'Measure again'], ['Esc', 'Stop measuring, clear the selection'], ['Ctrl + Click', 'Select one more'], ['Shift + drag', 'Select with a rectangle'], ['?', 'This window']]
  },
  clash: {
    title: 'Clash',
    steps: [
      ['Find clashes between disciplines', [
        'Open the models in <b>View</b>: Snapshots, then <b>Open ... together</b>.',
        'Come back here and click <b>Add the open models</b>. Each model goes to its discipline (ARC, CST, MEP).',
        'Click <b>Run clash tests</b>.',
        'Click a group. Item 1 is red, item 2 is green, the yellow dot is where they meet.',
        'Click <b>Jump to Revit</b> to see both elements in Revit.'
      ]],
      ['Work through the list', [
        'Set the status of a group on the right, and the discipline that has to solve it.',
        'To change several groups at once, hold <kbd>Ctrl</kbd> or <kbd>Shift</kbd> and click them.',
        'For a text, a person and a deadline, make an issue: <b>+ New issue</b>.',
        'Run again after changes in Revit. A clash that is gone becomes Resolved. The numbers of the groups stay the same.',
        '<b>Export</b> writes the groups that are in the list now.'
      ]]
    ],
    keys: [['↓ or N', 'Next group'], ['↑ or P', 'Previous group'], ['J', 'Jump to Revit'], ['F', 'Zoom to the clash'], ['H', 'Hide or show both panels'], ['Ctrl + Click, Shift + Click', 'Choose several groups'], ['Ctrl + A', 'Choose all groups of the list'], ['Esc', 'One group again'], ['?', 'This window']]
  }
};

export function openHelp(page) {
  const p = PAGES[page] || PAGES.compare;
  let d = document.getElementById('helpDlg');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'helpDlg';
    document.body.appendChild(d);
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  }
  if (d.open) return;
  d.innerHTML = `<div class="dh">Help: ${p.title}</div>
    <div class="db">${p.steps.map(([h, l]) => `<div><h4>${h}</h4><ol>${l.map((s) => `<li>${s}</li>`).join('')}</ol></div>`).join('')}
      <div><h4>Keyboard and mouse</h4><div class="keys">${p.keys.map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('')}</div></div>
      <div>Guide with pictures: <a href="${GUIDE}HUONG_DAN.md" target="_blank" rel="noopener">Tiếng Việt</a> · <a href="${GUIDE}GUIDE.md" target="_blank" rel="noopener">English</a></div></div>
    <div class="df"><button type="button" class="btn primary" data-close>Close</button></div>`;
  d.showModal();
  d.querySelector('.db').scrollTop = 0;
}
