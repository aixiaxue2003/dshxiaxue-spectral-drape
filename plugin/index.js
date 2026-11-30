/**
 * Host half of the Spectral Drape bundle.
 * The whole effect is browser-side; the Host row exists so the bundle owns a
 * plugin entry and the matching client module loads with the profile.
 */
export const name = 'dsh-spectral-drape'
export const inject = []

export function apply() {
  // Intentionally empty: no Host service, route, or tool is needed.
}
