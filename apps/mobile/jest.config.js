module.exports = {
  "preset": "react-native",
  "transformIgnorePatterns": [
    "node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage|react-redux|@reduxjs|immer|axios|expo|expo-.*|@expo|@expo/.*|socket.io-client|socket.io-parser|engine.io-client|engine.io-parser|matrix-js-sdk|uuid)/)"
  ],
  "setupFiles": [
    "<rootDir>/jest.setup.js"
  ]
}
