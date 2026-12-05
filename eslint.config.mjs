import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'firebase/**/*', 'firebase-hub/**/*', 'tests/**/*', 'ops/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
