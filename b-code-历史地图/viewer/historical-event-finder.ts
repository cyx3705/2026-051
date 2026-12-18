import type {HistoricalEvent} from '../contracts/project.js';

export interface HistoricalEventTools {
  entries(): readonly HistoricalEvent[];
  locate(event: HistoricalEvent): Promise<void>;
}

export function mountHistoricalEventFinder(locate: HistoricalEventTools['locate']) {
  const panel = document.querySelector<HTMLDetailsElement>('#historicalEventFinder')!;
  const form = panel.querySelector('form')!;
  const query = form.querySelector('input')!;
  const list = form.querySelector('select')!;
  const count = form.querySelector('output')!;
  const details = form.querySelector('article')!;
  const date = details.querySelector('time')!;
  const title = details.querySelector('strong')!;
  const description = details.querySelector('p')!;
  const jump = form.querySelector('button')!;
  const source = form.querySelector('a')!;
  const errorMessage = form.querySelector<HTMLElement>('[data-event-error]')!;
  let shown: readonly HistoricalEvent[] | undefined;
  let results: HistoricalEvent[] = [];
  let locating = false;
  const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
  const selected = () => results[list.selectedIndex];

  function showSelection() {
    const event = selected();
    details.hidden = !event;
    jump.disabled = locating || !event;
    source.hidden = !event;
    if (!event) return;
    date.dateTime = date.textContent = event.date;
    title.textContent = event.title;
    description.textContent = event.description ?? '';
    description.hidden = !event.description;
    source.href = event.source;
  }

  function filter() {
    const words = normalize(query.value).trim().split(/\s+/).filter(Boolean);
    const last = list.value;
    results = (shown ?? []).filter(event => {
      const search = normalize(`${event.date} ${event.title} ${event.description ?? ''}`);
      return words.every(word => search.includes(word));
    }).sort((a, b) => a.date.localeCompare(b.date));
    list.replaceChildren(...results.map(event => new Option(`${event.date} · ${event.title}`, event.id)));
    list.size = Math.max(2, Math.min(5, results.length));
    list.value = last;
    if (results.length && list.selectedIndex < 0) list.selectedIndex = 0;
    list.hidden = !results.length;
    count.textContent = results.length ? `${results.length} 条事件` : '没有匹配的事件';
    errorMessage.hidden = true;
    showSelection();
  }

  query.oninput = filter;
  list.onchange = () => { errorMessage.hidden = true; showSelection(); };
  list.ondblclick = () => form.requestSubmit();
  query.onkeydown = list.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const entry = selected();
    if (!entry || locating) return;
    locating = true;
    errorMessage.hidden = true;
    showSelection();
    try {
      await locate(entry);
    } catch (error) {
      errorMessage.textContent = error instanceof Error ? error.message : String(error);
      errorMessage.hidden = false;
    } finally {
      locating = false;
      showSelection();
    }
  };

  return (entries: readonly HistoricalEvent[], visible: boolean) => {
    panel.hidden = !visible || !entries.length;
    if (shown === entries) return;
    shown = entries;
    filter();
  };
}
