/**
 * MyTeam
 *
 * Skeleton for the MyTeam collaboration plugin: registers config and service entry points only; tools and UI come later.
 *
 * This Host row registers nothing yet — it is the same plugin shape as the
 * generated tool variant (`index.js` when a tool was requested), minus the
 * registration. Keep the two in step: the name and the `apply` signature are
 * the contract, only what you register differs.
 *
 * When you add something, wrap it in `ctx.effect(...)` so unloading the bundle
 * removes it, and declare the service before touching it:
 *
 *   export const inject = ['tools']
 *   ctx.effect(() => ctx.tools.register(myTool), 'myteam/my_tool')
 *
 * An undeclared `ctx.<service>` is refused by the context Proxy, and declaring a
 * service you never use leaves the plugin waiting for it forever.
 */

export const name = 'myteam'

export function apply(ctx) {
  // Nothing to register yet.
  void ctx
}