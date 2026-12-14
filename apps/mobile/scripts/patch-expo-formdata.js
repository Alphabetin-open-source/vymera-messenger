const fs = require('fs');
const path = require('path');

const file = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo',
  'src',
  'winter',
  'runtime.native.ts'
);

if (!fs.existsSync(file)) {
  process.exit(0);
}

const source = fs.readFileSync(file, 'utf8');
const needle = 'installFormDataPatch(FormData);';
if (!source.includes(needle)) {
  process.exit(0);
}

const replacement = [
  '// Release bundles evaluate this file before React Native installs the FormData',
  '// global. Reading that global throws and the process aborts on launch.',
  "const ReactNativeFormData = require('react-native/Libraries/Network/FormData').default;",
  'installFormDataPatch(ReactNativeFormData);',
].join('\n');

fs.writeFileSync(file, source.replace(needle, replacement));
