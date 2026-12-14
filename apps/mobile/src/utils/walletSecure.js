// Legacy module name — Wallet was renamed to Vault (documents, not money).
// Re-export vault APIs under old Wallet* names so any stale import keeps working.
export {
  hasVaultPin as hasWalletPin,
  setVaultPin as setWalletPin,
  verifyVaultPin as verifyWalletPin,
  changeVaultPin as changeWalletPin,
  markVaultUnlocked as markWalletUnlocked,
  isVaultSessionOpen as isWalletSessionOpen,
  lockVaultSession as lockWalletSession,
  getBiometricEnabled,
  setBiometricEnabled,
  biometricAvailable,
  unlockWithBiometric,
  listVaultNotes as listWalletNotes,
  saveVaultNote as saveWalletNote,
  removeVaultNote as removeWalletNote,
} from './vaultSecure';
