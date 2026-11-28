const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Expo 57 still resolves react-native/rn-get-polyfills, removed in RN 0.87.
// Use React Native's supported package entry while retaining Expo's serializer.
config.serializer.getPolyfills = ({ platform }) =>
  platform ? require('@react-native/js-polyfills')() : [];

// pnpm workspaces expose internal packages (@vehicles-marketplace/*) as
// symlinks into packages/*/src, and Metro needs explicit help to follow
// them and to find the workspace root's node_modules — see
// https://docs.expo.dev/guides/monorepos/ for the recipe this mirrors.
config.watchFolders = [workspaceRoot];
config.resolver.unstable_enableSymlinks = true;
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

module.exports = config;
