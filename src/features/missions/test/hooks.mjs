// Loader hooks for logic.test.mjs: every "phone" gets its own copy of logic.js (imported as
// logic.js?phone=<id>) wired to its own fake store, all talking to one in-memory server.
export async function resolve(specifier, context, next) {
  if (specifier.endsWith('lib/store.js')) {
    // the whole query travels along, so "?phone=p1&tab=2" is a second device of the same guest
    const { search } = new URL(context.parentURL)
    return { url: new URL(`./fake-store.mjs${search}`, import.meta.url).href, shortCircuit: true }
  }
  if (specifier.endsWith('ui/index.jsx')) {
    return { url: new URL('./fake-ui.mjs', import.meta.url).href, shortCircuit: true }
  }
  return next(specifier, context)
}
