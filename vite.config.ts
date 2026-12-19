import { defineConfig } from '@opencloud-eu/extension-sdk'

export default defineConfig({
  name: 'opencloud-contacts',
  test: {
    // jsdom, not node: the extension-sdk (8.3+) injects a setup file that
    // appends a <base> to document.head, and the app's own component tests
    // already run under jsdom. A node default made that setup file throw
    // ("document is not defined") on every test file.
    environment: 'jsdom'
  }
})
