/**
 * Tailwind CSS v4 emits CSS `@property` custom property registrations that
 * Chromium only evaluates at the top-level document scope (not inside Shadow
 * DOM roots). Hoist `@property { ... }` blocks once per host style ID into
 * `document.head` so isolated workspaces render borders, transforms, rings,
 * and transitions accurately with zero selector leakage into the outer shell.
 */
export function hoistCssAtProperties(rawCss: string, hostStyleId: string): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(hostStyleId)) return;
  const blocks: string[] = [];
  const re = /@property\s+--[^{]+\{[^}]*\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rawCss)) !== null) {
    blocks.push(match[0]);
  }
  if (blocks.length === 0) return;
  const style = document.createElement('style');
  style.id = hostStyleId;
  style.textContent = blocks.join('\n');
  document.head.appendChild(style);
}
