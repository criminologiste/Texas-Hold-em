/** Reject missing, example and undersized production credentials before opening storage. */
export function validateProductionEnvironment(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== 'production') return;
  const placeholders = /change[-_ ]?(?:me|this)|replace[-_ ]?with|development-secret|example/i;
  for (const [name, minimum] of [['ADMIN_PASSWORD', 12], ['SESSION_SECRET', 32]] as const) {
    const value = env[name]?.trim() ?? '';
    if (value.length < minimum || placeholders.test(value)) {
      throw new Error(name + ' must be configured with a non-placeholder value of at least ' + minimum + ' characters in production');
    }
  }
  if (Boolean(env.TURN_HOST) !== Boolean(env.TURN_SECRET)) {
    throw new Error('TURN_HOST and TURN_SECRET must be configured together');
  }
}
