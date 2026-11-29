/**
 * Shared overlay layer registry (`beui.dev` motion pattern) so Escape keys and
 * modal focus traps resolve deterministically from innermost to outermost.
 */

export interface Layer {
  /** Whether `target` belongs to this layer (its panel, portals, trigger). */
  contains: (target: Node) => boolean;
  /** True for focus traps and modal scopes, which pull stray focus back. */
  traps?: boolean | undefined;
  /** False for a layer that ignores Escape, so the key reaches the one below. */
  escape?: boolean | undefined;
}

const stack: Layer[] = [];
const escapeOwners = new WeakMap<Event, Layer | undefined>();
let listening = false;

function innermostEscapeLayer(): Layer | undefined {
  for (let index = stack.length - 1; index >= 0; index--) {
    const entry = stack[index];
    if (entry && entry.escape !== false) return entry;
  }
  return undefined;
}

function recordEscapeOwner(event: KeyboardEvent): void {
  if (event.key === 'Escape') escapeOwners.set(event, innermostEscapeLayer());
}

/** Registers an open layer. Call the returned function when it closes. */
export function openLayer(layer: Layer): () => void {
  if (typeof document !== 'undefined' && !listening) {
    document.addEventListener('keydown', recordEscapeOwner, true);
    listening = true;
  }
  stack.push(layer);
  return () => {
    const index = stack.indexOf(layer);
    if (index !== -1) stack.splice(index, 1);
  };
}

/** Whether this Escape is `layer`'s to answer: it was innermost when the key went down. */
export function ownsEscape(layer: Layer, event: KeyboardEvent): boolean {
  if (event.defaultPrevented) return false;
  const owner = escapeOwners.has(event) ? escapeOwners.get(event) : innermostEscapeLayer();
  return owner === layer;
}

/** Whether `target` sits in a layer opened on top of `layer`. */
export function inLayerAbove(layer: Layer, target: Node): boolean {
  const index = stack.indexOf(layer);
  return stack.slice(index + 1).some((above) => above.contains(target));
}

/** Whether a focus trap is open on top of `layer`; stray focus is that one's to pull back. */
export function trapAbove(layer: Layer): boolean {
  const index = stack.indexOf(layer);
  return stack.slice(index + 1).some((above) => Boolean(above.traps));
}
