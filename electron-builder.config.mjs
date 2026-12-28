// No `productName`: Electron would name the profile folder after it, and the
// installed app would not find the sign-in made with `pnpm dev`.
export default {
  appId: 'io.github.alipw.spotify-that-does-not-suck',
  electronDist: 'node_modules/electron/dist',
  electronLanguages: ['en-US'],
  directories: { output: 'dist' },
  // Everything is bundled into out/, so no node_modules are needed.
  files: ['out/**', 'package.json', '!node_modules'],
  npmRebuild: false,
  publish: null,
  linux: { target: 'dir', category: 'AudioVideo', executableName: 'spotify-that-does-not-suck' },
}
