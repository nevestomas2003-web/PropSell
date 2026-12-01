export async function resolve(specifier, context, next) {
  if (specifier === '@neondatabase/serverless') return { url: new URL('./neon-stub.mjs', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
