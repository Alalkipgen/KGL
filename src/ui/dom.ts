/** Small DOM builder for the overlays. Text goes in as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; onClick?: () => void } = {},
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text) node.textContent = props.text;
  if (props.onClick) node.addEventListener('click', props.onClick);
  if (tag === 'button') (node as HTMLButtonElement).type = 'button';
  node.append(...children);
  return node;
}

/** A button that acts the moment it is touched, even while another finger holds the Floating Joystick. */
export function press(className: string, label: string, act: () => void): HTMLButtonElement {
  const button = el('button', { class: className, text: label });
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    act();
  });
  return button;
}

/** Moves a node to (x, y), percent of the screen, by its transform alone, written only when it moves. */
export function placer(node: HTMLElement) {
  let shown = '';
  return (x: number, y: number) => {
    const px = Math.round((x * window.innerWidth) / 100);
    const py = Math.round((y * window.innerHeight) / 100);
    const at = `translate3d(${px}px, ${py}px, 0)`;
    if (at !== shown) node.style.transform = shown = at;
  };
}
