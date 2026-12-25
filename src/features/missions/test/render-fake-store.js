let current = null
export function __set(p) { current = p }
export const useParty = () => current
export const getParty = () => current
export const serverNow = () => current.now
export const api = {}
export const useSignal = () => {}
export const onSignal = () => () => {}
