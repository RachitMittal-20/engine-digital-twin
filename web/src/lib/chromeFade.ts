// The classes that hide the page around the twin's opening shot and bring it back (ADR-0047). Gone at once, back slowly.
// Used by AppShell (sidebar, top bar) and TwinPage (panels on the stage), so everything arrives together. Pair it with
// `inert`, or invisible controls could still be reached. Under reduced motion the CSS reset makes it instant.
export const chromeFade = (hidden: boolean): string => (hidden ? 'opacity-0' : 'opacity-100 transition-opacity duration-700')
