// Commented-out server key — must be ignored by FlagPilot's AST scanner:
// const oldKey = "ser.FAKE_COMMENTED_KEY_IGNORED_000000000";

// FAKE hardcoded Flagsmith server-side key in frontend code (must be detected & masked)
export const FRONTEND_SDK_INIT = {
  environmentID: 'ser.FAKE_DEMO_FRONTEND_KEY_00000000001',
};
