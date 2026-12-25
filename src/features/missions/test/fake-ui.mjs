export function toast(message) {
  globalThis.__toasts.push(message)
}
export function haptic() {}
