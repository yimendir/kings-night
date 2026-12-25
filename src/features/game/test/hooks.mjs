// Module hook for logic.test.mjs: every "phone" imports logic.js?phone=<id>, and its import of
// the shared store is redirected to a fake store bound to that phone.
export async function resolve(specifier, context, next) {
  if (specifier.endsWith('lib/store.js') && context.parentURL) {
    const { search } = new URL(context.parentURL) // ?phone=<id>&run=<n>: same instance the test imports
    return { url: new URL(`./fake-store.mjs${search}`, import.meta.url).href, shortCircuit: true }
  }
  return next(specifier, context)
}
