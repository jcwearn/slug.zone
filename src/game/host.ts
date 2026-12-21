/**
 * The page that frames the game says when it hides the frame. The browser does not: a frame taken off
 * the screen is still a visible document, and its sound plays on.
 */

/** jacksonwearn.com, and the preview its Worker gets for every branch and commit. */
const HOSTS =
  /^https:\/\/((www\.)?jacksonwearn\.com|[a-z0-9-]+-jackson-wearn\.jacksonwearn\.workers\.dev)$/

/** Whether `host`, the framing page, has just hidden or shown the game; null for any other message. */
export function hiddenByHost(
  { origin, source, data }: Pick<MessageEvent<unknown>, 'origin' | 'source' | 'data'>,
  host: MessageEventSource,
): boolean | null {
  if (source !== host || !HOSTS.test(origin)) return null
  const said = data as { type?: unknown; hidden?: unknown } | null
  return said?.type === 'jw:visibility' && typeof said.hidden === 'boolean' ? said.hidden : null
}
