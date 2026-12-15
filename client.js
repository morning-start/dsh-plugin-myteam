/**
 * MyTeam Web 端产物 —— **生成物，勿手改**。
 *
 * 这个文件不是手写代码：它是 client/ 下 19 个模块按依赖顺序拼接出来的宿主入口
 * （入口 client/entry.mjs，页面 client/views/，面板壳 client/panel.js，共享件 client/runtime|state|format|nav|theme|components）。
 * 行数 ≈ 各模块之和，所以看起来很长；**review 与改代码都请读 client/ 下的源文件**。
 *
 * 改完源码跑 `npm run build:client` 重新生成；`node scripts/build-client.mjs --check` 会拦过期产物。
 *
 * 三条真机验过的 wire 事实：
 * 1. 客户端 ctx 是严格代理：inject 要写 'remote' 和 'remote.commands'；
 * 2. execute 第一个位置参数在 wire 上是 agentId 字符串；
 * 3. 命令要声明 input 才能带参数；remote.* 返回 { ok, value }。
 */

/**
 * 客户端入口（源文件）：宿主只加载生成的 `client.js`，它是本文件 + 模块拼接后的产物。
 *
 * 这里只做三件事：拿 React、装配 `ui` 与 `panel`、把 `inject` / `apply` 交给宿主。
 * 真正的页面在 `views/`，面板状态在 `panel.js`。
 */

window.__ModuleLoader__.load({
  id: '@morning-start/dsh-plugin-myteam',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

  // ---- client/theme.js ----

/**
 * 面板的样式表：整段作用域 CSS，全部挂在 `.mt-` 下。
 *
 * 从 `client.js` 原样搬出（逐字一致，parity 测试比对）；插入 DOM 的 id 也不变——
 * 改了 STYLE_ID 会在热更新时留下两份样式。
 */

const STYLE_ID = 'myteam-panel-style'

const CSS = `
.mt-root{display:flex;flex:1 1 auto;width:100%;height:100%;min-height:0;background:var(--dsw-alias-bg-base,var(--dsh-bg,#fff));color:var(--dsw-alias-label-primary,var(--dsh-fg,#1f2328));font-size:14px;line-height:1.55}
.mt-rail{flex:0 0 64px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 0;border-right:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));position:sticky;top:0;align-self:flex-start;max-height:100dvh;overflow:auto;background:inherit}
.mt-rail-brand{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;font:600 12px/1 var(--dsh-font-code,ui-monospace,monospace);color:#fff;background:var(--dsw-alias-brand-primary,#2f5fd0);margin-bottom:6px}
.mt-rail-btn{width:48px;border:0;background:none;border-radius:8px;padding:6px 2px;display:flex;flex-direction:column;align-items:center;gap:3px;cursor:pointer;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font:inherit;font-size:12px}
.mt-rail-btn svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.mt-rail-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}
.mt-rail-btn.on{color:var(--dsw-alias-label-primary,var(--dsh-fg,#1f2328));background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}
.mt-rail-btn.on svg{stroke:var(--dsw-alias-brand-primary,var(--dsh-accent,#2563eb))}
.mt-pane{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}
.mt-hd{display:flex;align-items:flex-start;gap:12px;padding:18px 22px 12px}
.mt-hd h2{margin:0;font-size:17px;font-weight:600;letter-spacing:-.01em;display:flex;align-items:baseline;gap:8px}
.mt-scope{font-size:12px;font-weight:400;color:var(--dsw-alias-label-tertiary,var(--dsh-muted,#5c6167))}
.mt-sub{margin:4px 0 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-sub i{width:1px;height:11px;background:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-hd-r{margin-left:auto;display:flex;gap:6px}
.mt-ibtn{display:inline-flex;align-items:center;gap:5px;height:28px;white-space:nowrap;padding:0 10px;font:inherit;font-size:12px;color:inherit;background:none;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:6px;cursor:pointer}
.mt-ibtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}
.mt-ibtn svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.mt-bar{display:flex;align-items:center;gap:8px;padding:0 22px 12px;flex-wrap:wrap}
.mt-chipbar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
.mt-chip{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:999px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-body{flex:1;min-height:0;overflow:auto;padding:0 22px 32px}
.mt-grid{display:grid;gap:10px}
.mt-c4{grid-template-columns:repeat(4,minmax(0,1fr))}
.mt-c2{grid-template-columns:repeat(2,minmax(0,1fr))}
.mt-card{display:block;text-align:left;padding:12px 14px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent));color:inherit;text-decoration:none;font:inherit;cursor:pointer}
.mt-card:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.03))}
.mt-stat .mt-desc{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));margin-bottom:2px}
.mt-stat .mt-num{font-size:22px;font-weight:600;letter-spacing:-.02em;line-height:1.15}
.mt-banner{display:flex;gap:10px;align-items:flex-start;margin:12px 0 0;padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-state-warning-primary,#b45309);font-size:13px}
.mt-banner.info{border-color:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));background:var(--dsw-alias-bg-layer-2,transparent)}
.mt-banner-ic{width:16px;height:16px;border-radius:50%;border:1.5px solid currentColor;display:flex;align-items:center;justify-content:center;font-size:11px;line-height:1;flex:0 0 auto;opacity:.7;margin-top:1px}
.mt-banner b{display:block;margin-bottom:2px}
.mt-mono{font-family:var(--dsh-font-code,ui-monospace,monospace);font-size:12px}
.mt-layer{display:flex;align-items:center;gap:8px;margin:22px 0 10px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-layer b{color:var(--dsw-alias-label-primary,var(--dsh-fg,#1f2328));font-size:13px}
.mt-layer i{flex:1;height:1px;background:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:9px}
.mt-row+.mt-row{margin-top:8px}
.mt-nm{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:0 1 auto}
.mt-dot{width:7px;height:7px;border-radius:50%;flex:0 0 auto;background:var(--dsw-alias-label-tertiary,#9aa0a6)}
.mt-dot.run{background:var(--mt-run,var(--dsw-alias-state-ok-primary,#15803d))}
.mt-dot.gate{background:var(--mt-gate,var(--dsw-alias-state-warning-primary,#b45309))}
.mt-dot.fail{background:var(--mt-fail,var(--dsw-alias-state-error-primary,#b91c1c))}
.mt-tag{font-size:12px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));white-space:nowrap;font-size:12px}
.mt-mem-hd{display:flex;align-items:flex-end;justify-content:space-between;margin:2px 0 0}
.mt-h2{font-size:20px;font-weight:600;letter-spacing:-.01em;margin:0;display:flex;align-items:baseline;gap:10px}
.mt-h2-tag{font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-mem-sub{display:flex;align-items:center;gap:8px;margin:6px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-sep{width:1px;height:11px;background:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-bank{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;padding:12px 14px;margin-top:10px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-bank-h{display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:4px}
.mt-bank-n{margin-left:auto;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font-variant-numeric:tabular-nums}
.mt-line{display:flex;align-items:baseline;gap:10px;padding:7px 0;border-top:1px dashed var(--mt-line-soft,var(--dsh-line,#e5e7eb))}
.mt-line-tx{font-size:13px;line-height:1.55;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-line-meta{margin-left:auto;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));white-space:nowrap;flex:0 0 auto}
.mt-bank-f{margin-top:8px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-progress{height:4px;border-radius:999px;background:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));overflow:hidden;margin-top:8px}
.mt-progress i{display:block;height:100%;border-radius:999px;background:var(--mt-run,var(--dsw-alias-state-ok-primary,#15803d))}
.mt-tree{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;padding:2px 14px;margin-top:10px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-tr{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--mt-line-soft,var(--dsh-line,#e5e7eb));cursor:pointer}
.mt-tr:last-child{border-bottom:0}
.mt-tr.d1{padding-left:22px}
.mt-tr.d2{padding-left:44px}
.mt-tr.d2:before{content:'';position:absolute;margin-left:-12px;width:8px;height:8px;border-left:1px solid var(--dsh-line,#e5e7eb);border-bottom:1px solid var(--dsh-line,#e5e7eb)}
.mt-tr-meta{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-steps{margin:12px 0 0 18px;padding:0;display:grid;gap:6px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-steps b{color:var(--dsw-alias-label-primary,var(--dsh-fg,#1f2328))}
.mt-pre{margin:12px 0 0;padding:10px 12px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:8px;background:var(--dsw-alias-bg-layer-2,transparent);overflow:auto;font-family:var(--dsh-font-code,ui-monospace,monospace);font-size:12px}
.mt-steps code{font-family:var(--dsh-font-code,ui-monospace,monospace);font-size:12px}
.mt-degraded{border:1px solid var(--dsw-alias-state-error-primary,#b91c1c);border-radius:10px;padding:10px 14px;margin:10px 0 0;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-state-card{max-width:600px;margin:40px auto;padding:22px 24px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:12px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-skel{display:grid;gap:10px;margin-top:16px}
.mt-skel i{display:block;height:12px;border-radius:6px;background:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));opacity:.5}
.mt-graph-wrap{overflow:auto;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;padding:8px;margin-top:12px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-graph{display:block;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-graph-edge{fill:none;stroke:currentColor;stroke-opacity:.3;stroke-width:1.2}
.mt-graph-node{cursor:pointer}
.mt-graph-node.selected .mt-graph-box{stroke:var(--dsw-alias-brand-primary,#2f5fd0);stroke-width:2.4}
.mt-graph-node.selected .mt-graph-id{fill:var(--dsw-alias-brand-primary,#2f5fd0)}
.mt-graph-box{fill:var(--dsw-alias-bg-layer-1,transparent);stroke:var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-graph-box.ok,.mt-graph-box.run{stroke:var(--mt-run,var(--dsw-alias-state-ok-primary,#15803d))}
.mt-graph-box.gate{stroke:var(--mt-gate,var(--dsw-alias-state-warning-primary,#b45309))}
.mt-graph-dot{fill:var(--mt-idle,var(--dsw-alias-label-tertiary,#9aa0a6))}
.mt-graph-dot.ok,.mt-graph-dot.run{fill:var(--mt-run,var(--dsw-alias-state-ok-primary,#15803d))}
.mt-graph-dot.gate{fill:var(--mt-gate,var(--dsw-alias-state-warning-primary,#b45309))}
.mt-graph-id{font-family:var(--dsh-font-code,ui-monospace,monospace);font-size:11px;fill:var(--dsw-alias-label-primary,var(--dsh-fg,#1f2328))}
.mt-graph-title{font-size:12px;fill:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-lanes{display:grid;grid-template-columns:150px repeat(6,minmax(0,1fr));gap:4px 6px;margin-top:12px}
.mt-lane-cell{min-height:52px;min-width:0;padding:4px;border-bottom:1px solid var(--mt-line-soft,var(--dsh-line,#e5e7eb))}
.mt-lane-cell .mt-task{font-size:12px;min-width:0}
.mt-lane-cell .mt-task .mt-t1{white-space:normal;overflow-wrap:anywhere}
.mt-lane-cell .mt-task-m{white-space:normal;overflow-wrap:anywhere}
.mt-lane-head{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));padding:4px 6px;border-bottom:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb))}
.mt-lane-who{display:flex;align-items:center;gap:8px;padding:8px 6px;border-bottom:1px solid var(--mt-line-soft,var(--dsh-line,#e5e7eb))}
.mt-lane-cell{min-height:52px;min-width:0;padding:4px;border-bottom:1px solid var(--mt-line-soft,var(--dsh-line,#e5e7eb))}
.mt-lane-cell .mt-task{font-size:12px;min-width:0}
.mt-def-zone{display:flex;align-items:center;gap:8px;margin-top:6px;min-width:0}
.mt-def-zone .mt-muted-sm{overflow-wrap:anywhere}
.mt-def-roles{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}
.mt-role-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;margin-top:12px}
.mt-role-card{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:12px;padding:12px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent));display:flex;flex-direction:column;gap:8px;min-width:0;text-align:left;font:inherit;color:inherit}
.mt-role-card.clickable{cursor:pointer}
.mt-role-card:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f5fd0) 35%,var(--dsw-alias-line-secondary,#e5e7eb))}
.mt-role-card-h{display:flex;align-items:center;gap:6px;min-width:0;font-size:13px}
.mt-role-card-h b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mt-role-purpose{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.mt-role-chips{display:flex;flex-wrap:wrap;gap:4px}
.mt-role-foot{display:flex;align-items:center;gap:6px;margin-top:auto;padding-top:6px;font-size:11px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-picks{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.mt-pick{display:flex;gap:9px;align-items:flex-start;text-align:left;font:inherit;color:inherit;cursor:pointer;padding:9px 11px;border-radius:10px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));background:var(--dsw-alias-bg-layer-1,transparent)}
.mt-pick.on{border-color:var(--dsw-alias-brand-primary,#2f5fd0);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary,#2f5fd0) 16%,transparent)}
.mt-pick-dot{width:14px;height:14px;border-radius:50%;border:2px solid var(--dsw-alias-line-secondary,var(--dsh-line,#c7cdd6));margin-top:2px;flex:none}
.mt-pick.on .mt-pick-dot{border-color:var(--dsw-alias-brand-primary,#2f5fd0);background:var(--dsw-alias-brand-primary,#2f5fd0)}
.mt-pick-tx{display:flex;flex-direction:column;gap:2px;min-width:0}
.mt-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px 14px;margin-top:12px}
.mt-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.mt-field-k{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-input{width:100%;box-sizing:border-box;font:inherit;font-size:13px;padding:7px 9px;border-radius:9px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent));color:inherit;min-width:0}
.mt-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#2f5fd0);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary,#2f5fd0) 18%,transparent)}
textarea.mt-input{resize:vertical;min-height:64px}
.mt-pre{margin:10px 0 0;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsh-soft,#f4f5f7));font:12px/1.6 var(--mt-mono,ui-monospace,SFMono-Regular,Menlo,monospace);white-space:pre-wrap;word-break:break-word}
.mt-actions{display:flex;gap:8px;align-items:center}
.mt-team{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:12px;padding:14px;margin-top:12px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-team-h{display:flex;align-items:center;gap:8px;font-size:14px}
.mt-team-n{margin-left:auto;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font-variant-numeric:tabular-nums}
.mt-team-meta{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:10px 0 0;font-size:12px}
.mt-team-meta .mt-k{color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-team-meta .mt-v{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mt-team-roster{margin-top:10px}
.mt-left-group{opacity:.72}
.mt-grow{flex:1;min-width:0}
.mt-kws{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
.mt-kw{font-size:12px;padding:1px 7px;border-radius:6px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-cols{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;align-items:stretch}
.mt-col{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;padding:8px;min-height:240px}
.mt-col-h{display:flex;justify-content:space-between;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));margin-bottom:8px}
.mt-task{border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:8px;padding:7px 9px;font-size:13px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent))}
.mt-task+.mt-task{margin-top:6px}
.mt-task-h{display:flex;align-items:center;gap:6px;margin-bottom:3px}
.mt-task-m{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-dep{font-size:12px;color:var(--mt-gate,var(--dsw-alias-state-warning-primary,#b45309));margin-top:3px}
.mt-col-h .mt-dot{width:6px;height:6px}
.mt-col-n{margin-left:auto;font-variant-numeric:tabular-nums}
.mt-task .mt-t1{font-weight:500;margin-bottom:1px}
.mt-task .mt-mono{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mt-empty{padding:14px 0;font-size:13px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-err{padding:14px;border-radius:10px;border:1px solid var(--dsw-alias-state-error-primary,#b91c1c);font-size:13px;white-space:pre-wrap}
.mt-captain{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:14px 0 10px;padding:10px 12px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px}
.mt-captain b{font-weight:600}
.mt-captain .mt-mono{opacity:.8}
.mt-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
@media (max-width:1120px){.mt-cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
.mt-mcard{display:flex;flex-direction:column;gap:7px;text-align:left;width:100%;padding:12px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:10px;background:var(--dsw-alias-bg-layer-1,var(--dsh-card,transparent));color:inherit;font:inherit;cursor:pointer}
.mt-mcard:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.03))}
.mt-mcard-h{display:flex;align-items:center;gap:8px;min-width:0}
.mt-av{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:600;color:#fff;background:var(--dsw-alias-brand-primary,#2f5fd0);flex:0 0 auto}
.mt-dchip{font-size:12px;padding:0 5px;border-radius:5px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-doing{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));min-width:0}
.mt-doing .mt-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mt-purpose{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:3em}
.mt-cap{display:flex;flex-direction:column;gap:4px}
.mt-cap-row{display:flex;gap:6px;align-items:baseline;min-width:0}
.mt-cap-k{flex:0 0 32px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-cap-v{display:flex;gap:4px;flex-wrap:wrap;align-items:center;min-width:0}
.mt-cap-more{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));cursor:help}
.mt-foot{display:flex;gap:8px;align-items:center;margin-top:2px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font-family:var(--dsh-font-code,ui-monospace,monospace)}
.mt-foot .mt-go{margin-left:auto;font-family:var(--dsh-font,inherit)}
.mt-ac{display:flex;gap:8px;align-items:flex-start;padding:4px 0;font-size:13px;line-height:1.5}
.mt-ac .mt-dot{margin-top:6px}
.mt-muted-sm{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-back{display:inline-flex;align-items:center;gap:4px;margin-bottom:10px;padding:4px 8px;min-height:24px;border:0;background:none;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font:inherit;font-size:12px;cursor:pointer}
.mt-dl{display:grid;grid-template-columns:96px 1fr;gap:6px 12px;font-size:13px}
.mt-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;font:inherit;font-size:12px;border-radius:6px;border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));background:none;color:inherit;cursor:pointer}
.mt-btn:disabled{opacity:.5;cursor:default}
.mt-split{position:relative;display:inline-flex}
.mt-split>.mt-btn:first-child{border-top-right-radius:0;border-bottom-right-radius:0}
.mt-split-caret{padding:0 8px;border-left:0;border-top-left-radius:0;border-bottom-left-radius:0}
.mt-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:30;min-width:240px;padding:4px;display:flex;flex-direction:column;gap:2px;background:var(--dsw-alias-bg-base,var(--dsh-bg,#fff));border:1px solid var(--dsw-alias-line-secondary,var(--dsh-line,#e5e7eb));border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12)}
.mt-menu-item{display:flex;flex-direction:column;align-items:flex-start;gap:2px;border:0;background:none;padding:8px 10px;border-radius:6px;text-align:left;cursor:pointer;color:inherit;font:inherit}
.mt-menu-item:hover:not(:disabled){background:var(--dsw-alias-bg-secondary,var(--dsh-bg-secondary,#f5f6f8))}
.mt-menu-item:disabled{opacity:.5;cursor:default}
.mt-menu-item small{font-size:11px;opacity:.7}
.mt-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}
.mt-btn.primary{border-color:transparent;background:var(--dsw-alias-brand-primary,#2f5fd0);color:#fff}
.mt-btn.primary:hover{filter:brightness(1.06)}
.mt-btn:disabled{opacity:.6;cursor:default}
.mt-actions{display:flex;align-items:center;gap:8px;margin:2px 0 14px;flex-wrap:wrap}
.mt-note{font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-action-err{margin:0 0 12px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-state-error-primary,#b91c1c);font-size:12px;white-space:pre-wrap}
.mt-dl dt{color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167));font-size:12px}
.mt-dl dd{margin:0;min-width:0}
.mt-runs{display:grid;gap:10px}
.mt-run .mt-purpose{min-height:0}
.mt-run-meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary,var(--dsh-muted,#5c6167))}
.mt-kcard .mt-purpose{min-height:0}
.mt-kcard .mt-kws{margin-top:6px}
.mt-khead{display:flex;align-items:center;gap:8px;min-width:0}
.mt-khead .mt-nm{flex:1}
.mt-khead .mt-kdetail{white-space:normal;overflow:visible;text-overflow:clip}
/* 面板是**桌面窗格**：设计稿按 1280 画。窄到手机宽度时只做"不塌"的兜底，不追求好看 */
@media (max-width:900px){
  .mt-c4{grid-template-columns:repeat(2,minmax(0,1fr))}
  .mt-cols{grid-template-columns:repeat(2,minmax(0,1fr))}
  .mt-cards{grid-template-columns:1fr}
  .mt-hd{flex-wrap:wrap}
}
@media (max-width:560px){
  .mt-c2{grid-template-columns:1fr}
  .mt-cols{grid-template-columns:1fr}
  .mt-rail{flex:0 0 52px}
}`

  // ---- client/format.js ----

/**
 * 面板的纯格式化函数：不碰 DOM、不碰宿主，输入什么返回什么。
 *
 * 从 `client.js` 原样搬出（行为必须逐字一致）：短 id、时间、状态点、状态中文。
 * 生成物里这些函数被拼进同一个 factory，模块本身可直接在 Node 里测。
 */

/** 任务 / 成员短号：最后 6 个字符；空与非字符串给 `—`。 */
const shortId = (id) => (typeof id === 'string' && id !== '' ? id.slice(-6) : '—')

/** 毫秒时间戳 → 本地时间串；非数字给 `—`。 */
const timeOf = (ms) => {
  if (!Number.isFinite(ms)) return '—'
  try {
    return new Date(ms).toLocaleString()
  } catch {
    return '—'
  }
}

/** 状态点的 class 名：运行 / 等待裁决 / 失败各一种颜色。 */
const statusDot = (status) => {
  if (status === 'active' || status === 'running') return 'mt-dot run'
  if (status === 'blocked' || status === 'gate') return 'mt-dot gate'
  if (status === 'cancelled' || status === 'failed') return 'mt-dot fail'
  return 'mt-dot'
}

/** 实体状态的中文（成员 / 团队 / 任务共用）。 */
const STATUS_ZH = {
  active: '在册',
  running: '进行中',
  planned: '待开工',
  blocked: '等依赖',
  gate: '待裁决',
  done: '已完成',
  cancelled: '已取消',
  released: '已释放',
  archived: '已归档',
  dissolved: '已解散',
  paused: '已暂停',
}

/** Run 状态的中文。 */
const RUN_STATUS_ZH = {
  planned: '计划中',
  running: '进行中',
  completed: '已完成',
  cancelled: '已取消',
}

/** 知识条目状态的中文。 */
const KNOWLEDGE_STATUS_ZH = {
  proposed: '待采纳',
  adopted: '已采纳',
  rejected: '已拒绝',
  superseded: '已被取代',
}

  // ---- client/nav.js ----

/**
 * 导航与看板列的常量：顺序就是界面顺序，改顺序等于改界面。
 */

/** 左侧导航（10 项）。`id` 是页标识，`icon` 是 24×24 的 path。 */
const NAV = [
  { id: 'overview', label: '概览', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { id: 'approval', label: '待确认', icon: 'M12 3l9 16H3zM12 9v4M12 16v.5' },
  { id: 'tasks', label: '任务', icon: 'M3 4h5v16H3zM10 4h5v11h-5zM17 4h4v7h-4z' },
  { id: 'team', label: '团队', icon: 'M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5M17 14a6 6 0 0 1 4 6' },
  { id: 'runs', label: '运行', icon: 'M4 7h12a3 3 0 0 1 3 3v7M7 4l-3 3 3 3M20 17l-3 3-3-3' },
  { id: 'knowledge', label: '知识', icon: 'M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h6' },
  { id: 'memory', label: '记忆', icon: 'M12 3a7 7 0 0 0-7 7c0 3 2 5 4 6v3h6v-3c2-1 4-3 4-6a7 7 0 0 0-7-7z' },
  { id: 'defs', label: '定义', icon: 'M4 5h16M4 12h10M4 19h7' },
  { id: 'settings', label: '设置', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2' },
  { id: 'audit', label: '审计', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2' },
]

/** 看板的六列：`[列 id, 中文名]`，顺序即从左到右。 */
const BUCKETS = [
  ['ready', '可开工'],
  ['blocked', '等依赖'],
  ['running', '进行中'],
  ['gate', '待裁决'],
  ['done', '已完成'],
  ['cancelled', '已取消'],
]

  // ---- client/state.js ----

/**
 * 面板的本地状态规则：会话绑定、轮询间隔、快照去重。
 *
 * 全是纯函数 / 一个极小的持有者；React 只负责把它们接到 state 上——
 * 这样"会话从哪来"和"什么时候不重渲染"可以被单测钉住。
 */

/** 轮询间隔：30 秒（每次轮询都是一条会话命令，会出现在会话轨迹里；页面隐藏时跳过）。 */
const POLL_MS = 30000

/**
 * 会话 id 的解析顺序（与 `MyTeamPanel` 一致）：
 * 1. 页签 / 顶栏传进来的 `sessionId`（有效就记住）；
 * 2. 模块里记住的 `activeSessionId`；
 * 3. 会话列表首项 `fallbackSessionId`。
 * @param {{ sessionId?: string | null, activeSessionId?: string | null, fallbackSessionId?: string | null }} input
 * @returns {{ sessionId: string | null, remember: boolean }}
 */
function resolveSessionId(input) {
  const prop = input?.sessionId
  if (typeof prop === 'string' && prop !== '') return { sessionId: prop, remember: true }
  const active = input?.activeSessionId
  if (typeof active === 'string' && active !== '') return { sessionId: active, remember: false }
  const fallback = input?.fallbackSessionId
  if (typeof fallback === 'string' && fallback !== '') return { sessionId: fallback, remember: false }
  return { sessionId: null, remember: false }
}

/**
 * 快照是否需要重渲染：`stamp` 没变就不换；老服务端没有 stamp 时退回 `rev`。
 * @param {any} previous
 * @param {any} parsed
 */
function sameSnapshot(previous, parsed) {
  if (!previous) return false
  if (previous.stamp) return previous.stamp === parsed?.stamp
  return previous.rev === parsed?.rev
}

/** 模块级的会话记忆（对应 client.js 里的 `activeSessionId`）。 */
function createSessionMemory() {
  let active = null
  return {
    get: () => active,
    set: (sessionId) => {
      active = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
      return active
    },
    clear: () => {
      active = null
    },
  }
}

  // ---- client/runtime.js ----

/**
 * 面板与宿主的唯一通道：会话命令 `execute`。
 *
 * 三条 wire 事实（改之前先读 `client.js` 顶部注释与台账 §6–§7）：
 * 1. 客户端 ctx 是严格代理，`inject` 要写 `'remote'` **和** `'remote.commands'`；
 * 2. `execute` 第一个位置参数是 **agentId 字符串**；
 * 3. 返回 **`{ ok, value }`**，`value.result` 才是命令自己的结果。
 *
 * 这里只做「发一行命令 → 解包 → 判断成功/失败」；React state 与轮询留在状态层，
 * 这样本模块可以在 Node 里用假 remote 直接测。
 */

/** 面板命令名：快照与所有面板动作都走它。 */
const PANEL_COMMAND = '/myteam_panel'

/**
 * 拼一行命令：`/myteam_panel {"op":"snapshot"}`。
 * @param {string} op
 * @param {Record<string, unknown>} [params]
 */
function panelLine(op, params = {}) {
  return `${PANEL_COMMAND} ${JSON.stringify({ op, ...params })}`
}

/** 客户端没拿到 remote 时的统一说法（真机踩过：注入键少一个，整个模块不 apply）。 */
const NO_REMOTE = '客户端没有拿到 ctx.remote.commands'

/**
 * 发一行命令，原样返回宿主结果；不判断成败。
 * @param {any} remote
 * @param {string} sessionId
 * @param {string} line
 */
async function executeLine(remote, sessionId, line) {
  const signal = new AbortController().signal
  return remote.execute(sessionId, line, [], signal)
}

/**
 * 解包 `{ ok, value }`：成功给 `value`，失败给错误说明（不再往下猜）。
 * @param {any} execution
 * @param {{ missing?: string }} [options] 没有 `result` 时用哪句话（快照与动作的旧文案不同，照旧）
 * @returns {{ ok: true, value: any } | { ok: false, error: string }}
 */
function unwrap(execution, options = {}) {
  if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
    return { ok: false, error: `命令失败：${execution.error?.message ?? '没有说明'}` }
  }
  const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
  const result = unwrapped?.result
  if (!result) {
    if (options.missing) return { ok: false, error: options.missing }
    return {
      ok: false,
      error: `宿主没有返回执行结果（命令未解析）。返回的键：${
        unwrapped && typeof unwrapped === 'object' ? Object.keys(unwrapped).join('/') : String(unwrapped)
      }`,
    }
  }
  if (result.kind === 'error') return { ok: false, error: result.text ?? '命令返回失败但没有说明' }
  return { ok: true, value: result }
}

/**
 * 取快照：返回 `{ status, snapshot?, error? }`，状态名与 `useSnapshot` 一致。
 *
 * `quiet: true` 表示"这是界面自己的轮询，不是人在读"：服务端据此不再把它算进"重复读"，
 * 也不附模型提示（面板轮询每 30 秒一条，不该看起来像有人在反复调命令）。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {{ quiet?: boolean }} [options]
 */
async function readSnapshot(remote, sessionId, options = {}) {
  if (!remote || typeof remote.execute !== 'function') {
    return { status: 'error', snapshot: null, error: `${NO_REMOTE}，无法向宿主取数据` }
  }
  if (typeof sessionId !== 'string' || sessionId === '') {
    return {
      status: 'needs-session',
      snapshot: null,
      error: '还没有绑定会话。先在任意会话的顶栏点一下「团队」，再回到这里。',
    }
  }
  try {
    const params = options.quiet === true ? { quiet: true } : {}
    const execution = await executeLine(remote, sessionId, panelLine('snapshot', params))
    const checked = unwrap(execution)
    if (!checked.ok) return { status: 'error', snapshot: null, error: checked.error }
    const parsed = JSON.parse(checked.value.text ?? '{}')
    return { status: 'ready', snapshot: parsed, error: null }
  } catch (cause) {
    return { status: 'error', snapshot: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * 面板动作（批准 / 解散 / 改设置 / 发布……）：成功时返回解析后的值。
 * 失败文案沿用各调用点原来的 `宿主没有返回执行结果（命令未解析）`。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {string} line
 * @returns {Promise<{ ok: true, value: any } | { ok: false, error: string }>}
 */
async function runPanelAction(remote, sessionId, line) {
  if (!remote || typeof remote.execute !== 'function') return { ok: false, error: NO_REMOTE }
  if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, error: '还没有绑定会话' }
  try {
    const execution = await executeLine(remote, sessionId, line)
    const checked = unwrap(execution, { missing: '宿主没有返回执行结果（命令未解析）' })
    if (!checked.ok) return checked
    const text = checked.value.text ?? ''
    if (text === '') return { ok: true, value: null }
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch {
      return { ok: true, value: text }
    }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

/**
 * 只读取文本的命令（成员 / 子代理记录）：返回原始文本。
 * @param {any} remote
 * @param {string | null} sessionId
 * @param {string} line
 * @returns {Promise<{ ok: true, text: string } | { ok: false, error: string }>}
 */
async function readCommand(remote, sessionId, line) {
  if (!remote || typeof remote.execute !== 'function') return { ok: false, error: NO_REMOTE }
  try {
    const execution = await executeLine(remote, sessionId, line)
    const checked = unwrap(execution, { missing: '宿主没有返回结果' })
    if (!checked.ok) return checked
    return { ok: true, text: checked.value.text ?? '' }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

  // ---- client/components/core.js ----

/**
 * 跨页复用的通用组件（无业务数据）。
 *
 * 全部通过 `makeCoreComponents({ h, useState })` 构造：
 * - 生成物里 `h` / `useState` 来自宿主注入，组件引用与拆前一致；
 * - 测试里传假 `h`（返回普通树）与假 `useState`，不需要 React 或浏览器。
 *
 * 只搬**逐字相同**的实现：class 名、文案、嵌套顺序都不改（基线截图逐屏对照）。
 */

/**
 * @param {{ h: Function, useState: Function }} deps
 */
function makeCoreComponents({ h, useState }) {
  const Icon = ({ d }) =>
    h(
      'svg',
      { viewBox: '0 0 24 24', 'aria-hidden': true },
      h('path', { d }),
    )

  /** 加载骨架：四条宽度不同的占位条。 */
  function Skeleton() {
    return h(
      'div',
      { className: 'mt-skel' },
      h('i', { style: { width: '38%' } }),
      h('i', { style: { width: '64%' } }),
      h('i', { style: { width: '52%' } }),
      h('i', { style: { width: '70%' } }),
    )
  }

  /** 读不到数据 / 没有绑定会话时的状态卡。 */
  function ErrorCard({ status, error, refresh }) {
    return h(
      'div',
      { className: 'mt-state-card' },
      h('h2', { className: 'mt-h2' }, status === 'needs-session' ? '还没有绑定会话' : '面板读不到数据'),
      h('p', { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.7 } }, error),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 12 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: refresh }, '重试'),
      ),
      status === 'needs-session'
        ? h('p', { className: 'mt-muted-sm', style: { marginTop: 10 } }, '在任意会话的顶栏点一下「团队」，再回到这里。')
        : null,
    )
  }

  /** 两行 + `…`：超出部分在 title 里给全，详情页也给全。 */
  function ChipRow({ k, items, mono }) {
    const shown = items.slice(0, 2)
    const rest = items.slice(2)
    return h(
      'div',
      { className: 'mt-cap-row' },
      h('span', { className: 'mt-cap-k' }, k),
      h(
        'span',
        { className: 'mt-cap-v' },
        shown.length === 0
          ? h('span', { className: 'mt-cap-more' }, '未声明')
          : shown.map((item) => h('span', { key: item, className: `mt-kw${mono ? ' mt-mono' : ''}` }, item)),
        rest.length > 0
          ? h('span', { className: 'mt-cap-more', title: `另有 ${rest.length} 个：${rest.join('、')}` }, `…${rest.length}`)
          : null,
      ),
    )
  }

  /** 降级提示：坏实体逐条列出，不静默过滤。 */
  function Unavailable({ snapshot }) {
    if (!snapshot.degraded) return null
    const rows = snapshot.unavailable ?? []
    return h(
      'div',
      { className: 'mt-degraded' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('span', { className: 'mt-dot fail' }),
        h('b', null, `${rows.length} 个实体会不出来`),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-muted-sm' }, '坏实体不会被过滤掉'),
      ),
      rows.slice(0, 20).map((row) =>
        h(
          'div',
          { key: `${row.kind}-${row.id}`, className: 'mt-line' },
          h('span', { className: 'mt-mono', style: { minWidth: 160 } }, `${row.kind} ${row.id}`),
          h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, row.message),
          h('span', { className: 'mt-line-meta' }, row.code),
        ),
      ),
      rows.length > 20 ? h('div', { className: 'mt-muted-sm', style: { marginTop: 6 } }, `另有 ${rows.length - 20} 条没有列出`) : null,
    )
  }

  /** 没有 project.json 时的三步指引。 */
  function EmptyProject({ project, onRefresh }) {
    return h(
      'div',
      { style: { maxWidth: 640, margin: '36px auto' } },
      h('h2', { className: 'mt-h2' }, '还没有初始化项目'),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.7 } },
        'myteam 在会话所在工作区里维护一个项目：事件日志、角色与团队定义、记忆与回执。初始化只写一个 project.json，在那之前不写任何业务文件。',
      ),
      h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, `原因：${project.reason ?? '没有 project.json'}`),
      h(
        'ol',
        { className: 'mt-steps' },
        h('li', null, h('b', null, '初始化'), '：让队长在会话里调用 ', h('code', null, 'myteam_init'), '（可带 projectId / name / zones）。'),
        h('li', null, h('b', null, '配 zone'), '：zones 决定角色能改哪些文件；不配就是空映射，聘任会被写集校验拦住。'),
        h('li', null, h('b', null, '建队'), '：', h('code', null, 'myteam_create_team'), ' → 聘成员 → 派活。'),
      ),
      h(
        'pre',
        { className: 'mt-pre' },
        'myteam_init {"projectId":"my-app","name":"我的项目","zones":{"app":["app/**"],"docs":["docs/**"]}}',
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 12 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: onRefresh }, '重新读取'),
      ),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 10 } },
        '面板不能替你调工具：工具只对模型开放。所以这一步必须在会话里说一句。',
      ),
    )
  }

  /** 生成指令的表单卡（新建任务 / 建队 / 聘成员 / 依赖 / 裁决都用它）。 */
  function InstructionCard({ title, hint, specs, makeParams, onClose, choices }) {
    const [values, setValues] = useState(() => Object.fromEntries(specs.map((spec) => [spec.key, spec.default ?? ''])))
    const [output, setOutput] = useState('')
    const [copied, setCopied] = useState(false)
    const set = (key, value) => setValues((previous) => ({ ...previous, [key]: value }))

    const generate = () => {
      const result = makeParams(values)
      if (result.error) {
        setOutput(`（${result.error}）`)
        setCopied(false)
        return
      }
      setOutput(`请调用 ${result.tool}，参数如下：\n${JSON.stringify(result.params, null, 2)}`)
      setCopied(false)
    }

    const copy = async () => {
      try {
        await navigator.clipboard.writeText(output)
        setCopied(true)
      } catch {
        setCopied(false)
      }
    }

    return h(
      'div',
      { className: 'mt-state-card', style: { marginTop: 12 } },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, title),
        h('span', { className: 'mt-grow' }),
        h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
      ),
      h('p', { className: 'mt-muted-sm', style: { marginTop: 6, lineHeight: 1.7 } }, hint),
      (choices ?? []).length > 0
        ? h(
            'div',
            { className: 'mt-picks' },
            choices.map((choice) =>
              h(
                'button',
                {
                  key: choice.value,
                  type: 'button',
                  className: `mt-pick${values[choice.key] === choice.value ? ' on' : ''}`,
                  onClick: () => set(choice.key, choice.value),
                },
                h('span', { className: 'mt-pick-dot' }),
                h('span', { className: 'mt-pick-tx' }, h('b', null, choice.label), h('span', { className: 'mt-muted-sm' }, choice.detail ?? '')),
              ),
            ),
          )
        : null,
      h(
        'div',
        { className: 'mt-form' },
        specs.map((spec) =>
          h(
            'label',
            { key: spec.key, className: 'mt-field' },
            h('span', { className: 'mt-field-k' }, spec.label),
            spec.multiline
              ? h('textarea', {
                  className: 'mt-input',
                  rows: 3,
                  value: values[spec.key],
                  placeholder: spec.placeholder ?? '',
                  onChange: (event) => set(spec.key, event.target.value),
                })
              : h('input', {
                  className: 'mt-input',
                  value: values[spec.key],
                  placeholder: spec.placeholder ?? '',
                  onChange: (event) => set(spec.key, event.target.value),
                }),
          ),
        ),
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 10 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      ),
      output
        ? h(
            'div',
            null,
            h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, output),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 8 } },
              h('button', { type: 'button', className: 'mt-btn', onClick: copy }, copied ? '已复制' : '复制指令'),
            ),
          )
        : null,
    )
  }

  return { Icon, Skeleton, ErrorCard, ChipRow, Unavailable, EmptyProject, InstructionCard }
}

  // ---- client/views/overview.js ----

/**
 * 概览页：四块计数 + 计划横幅 + 团队卡。
 *
 * 签名 `renderOverview({ h, snapshot, go, ui })`：
 * - `h` 由入口注入（生成物里是 React.createElement）；
 * - `ui` 是共享组件（`ChipRow` / `Unavailable`），避免视图之间互相 import。
 * 数据只来自快照；点击只通过 `go(pageId)` 切页。
 */


/** 四块计数：团队 / 任务 / 在册成员 / 待处理命令。 */
function StatCards({ h, snapshot }) {
  const totals = snapshot.totals ?? {}
  const board = snapshot.board ?? { columns: {} }
  const running = (board.columns?.running ?? []).length
  const waiting = (board.columns?.gate ?? []).length
  const allTeams = snapshot.teams ?? []
  const dissolved = allTeams.filter((team) => team.status === 'dissolved').length
  const items = [
    {
      label: '团队',
      // 只报在册：解散是终态，混进总数会让"4 个团队"里两支其实已经没了（台账 §4.6）
      value: totals.teamsActive ?? allTeams.filter((team) => team.status === 'active').length,
      note: dissolved > 0 ? `另有 ${dissolved} 支已解散` : `${(snapshot.members ?? []).length} 名成员`,
    },
    { label: '任务', value: totals.tasks ?? 0, note: `${running} 个在跑 · ${waiting} 个待裁决` },
    { label: '在册成员', value: totals.membersActive ?? 0, note: '可接活的人' },
    { label: '待处理命令', value: totals.commandsPending ?? 0, note: '工作单队列' },
  ]
  return h(
    'div',
    { className: 'mt-grid mt-c4' },
    items.map((item) =>
      h(
        'div',
        { key: item.label, className: 'mt-card mt-stat' },
        h('div', { className: 'mt-desc' }, item.label),
        h('div', { className: 'mt-num' }, String(item.value)),
        h('div', { className: 'mt-desc', style: { marginTop: 2, marginBottom: 0 } }, item.note),
      ),
    ),
  )
}

function renderOverview({ h, snapshot, go, ui }) {
  const allTeams = snapshot.teams ?? []
  // 概览只铺在册团队：已解散的留在团队页看历史，不占这里的位置
  const teams = allTeams.filter((team) => team.status !== 'dissolved')
  const dissolved = allTeams.length - teams.length
  const planned = (snapshot.runs ?? []).filter((run) => run.status === 'planned')
  return h(
    'div',
    null,
    StatCards({ h, snapshot }),
    planned.length > 0
      ? h(
          'div',
          { className: 'mt-banner plan' },
          h('span', { className: 'mt-banner-ic' }, '!'),
          h(
            'div',
            null,
            h('b', null, `${planned.length} 个计划等你确认`),
            h('span', null, '计划批准只有人能点；批准之后 Run 才会开始。'),
          ),
          h('span', { className: 'mt-grow' }),
          h('button', { type: 'button', className: 'mt-btn', onClick: () => go('runs') }, '去确认'),
        )
      : null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '团队'),
      h('span', null, dissolved > 0 ? `${teams.length} 个在册 · ${dissolved} 支已解散` : `${teams.length} 个`),
      h('i'),
      h('button', { type: 'button', className: 'mt-ibtn', onClick: () => go('team') }, '看名册'),
    ),
    teams.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有团队。让队长在会话里调用 myteam_create_team。')
      : h(
          'div',
          { className: 'mt-grid mt-c2' },
          teams.map((team) => {
            const roster = (snapshot.members ?? []).filter((member) => member.teamId === team.id)
            // 名册只算在册的人：released / archived 归「已离开」，由团队页单独列，别让总览数字虚高。
            const members = roster.filter((member) => member.status !== 'released' && member.status !== 'archived')
            const left = roster.length - members.length
            return h(
              'div',
              { key: team.id, className: 'mt-card' },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', { className: statusDot(team.status) }),
                h('span', { className: 'mt-nm' }, team.name || team.id),
                h('span', { className: 'mt-tag' }, STATUS_ZH[team.status] ?? team.status),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, `${members.length} 人`),
                left > 0 ? h('span', { className: 'mt-tag' }, `${left} 已离开`) : null,
              ),
              h(
                'div',
                { className: 'mt-mono', style: { marginTop: 4, opacity: 0.75 } },
                team.goal || '（没有目标）',
              ),
              members.length === 0
                ? null
                : h(
                    'div',
                    { className: 'mt-kws' },
                    members
                      .slice(0, 6)
                      .map((member) =>
                        h('span', { key: member.id, className: 'mt-kw' }, member.instanceName || member.roleId),
                      ),
                  ),
            )
          }),
        ),
  )
}

  // ---- client/views/approval.js ----

/**
 * 「待确认」页：计划批准 / 待裁决任务 / 知识提案 / 待处理命令。
 *
 * 纯展示：批准的两步状态（confirmingId / busy / error）由入口持有，
 * 这里只按 props 渲染并回调 `onAsk` / `onApprove` / `onCancel` / `onOpenRun` / `onOpenTask`。
 *
 * **为什么「待裁决任务」也在这里**：成员交卷后任务停在 `gate`，只有队长 review 才往下走。
 * 它是最容易让人以为"系统卡住了"的一种状态——任务页上它只是看板一列，
 * 而这一页的承诺是"等你确认的事都在这里"。
 */


function renderApproval({
  h,
  snapshot,
  confirmingId,
  busy,
  error,
  onAsk,
  onApprove,
  onCancel,
  onOpenRun,
  onOpenTask,
}) {
  const planned = (snapshot.runs ?? []).filter((run) => run.status === 'planned')
  const waiting = (snapshot.board?.tasks ?? []).filter((task) => task.status === 'gate')
  const proposed = (snapshot.knowledge ?? []).filter((entry) => entry.status === 'proposed')
  const pending = (snapshot.commands ?? []).filter((command) => command.view === 'pending')
  const total = planned.length + waiting.length + proposed.length + pending.length

  if (total === 0) {
    return h('div', { className: 'mt-empty' }, '没有等你确认的事。计划批准、待裁决任务、知识提案、成员命令都会在这里出现。')
  }

  return h(
    'div',
    null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `计划待批准 ${planned.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `待裁决 ${waiting.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `知识提案 ${proposed.length}`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `待处理命令 ${pending.length}`),
    ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, error) : null,
    planned.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '计划批准'), h('span', null, '只有人能点'), h('i')),
          planned.map((run) =>
            h(
              'div',
              { key: run.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot gate' }),
                h('b', { className: 'mt-mono' }, run.id),
                h('span', { className: 'mt-tag' }, '计划中'),
                h('span', { className: 'mt-grow' }),
                h('button', { type: 'button', className: 'mt-btn', onClick: () => onOpenRun(run.id) }, '看详情'),
              ),
              h('div', { className: 'mt-task-m', style: { marginTop: 6 } }, run.workflowId),
              h('div', { className: 'mt-muted-sm', style: { marginTop: 4 } }, run.completionCondition || '（未写完成条件）'),
              h(
                'div',
                { className: 'mt-actions', style: { marginTop: 8 } },
                confirmingId === run.id
                  ? [
                      h(
                        'button',
                        { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: busy, onClick: () => onApprove(run.id) },
                        busy ? '批准中…' : '确认批准',
                      ),
                      h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: onCancel }, '取消'),
                    ]
                  : h(
                      'button',
                      { key: 'ask', type: 'button', className: 'mt-btn primary', onClick: () => onAsk(run.id) },
                      '批准并开跑',
                    ),
              ),
            ),
          ),
        )
      : null,
    waiting.length > 0
      ? h(
          'div',
          null,
          h(
            'div',
            { className: 'mt-layer' },
            h('b', null, '待裁决任务'),
            h('span', null, '成员已交卷，等队长 myteam_review'),
            h('i'),
          ),
          waiting.map((task) => {
            const attempts = Array.isArray(task.attempts) ? task.attempts.length : 0
            const evidence = Array.isArray(task.evidence) ? task.evidence.length : 0
            return h(
              'div',
              { key: task.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot gate' }),
                h('b', null, task.title || task.id),
                h('span', { className: 'mt-tag' }, '待裁决'),
                h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, shortId(task.id)),
                h('span', { className: 'mt-grow' }),
                h(
                  'button',
                  { type: 'button', className: 'mt-btn', onClick: () => onOpenTask?.(task.id) },
                  '去裁决',
                ),
              ),
              h(
                'div',
                { className: 'mt-muted-sm', style: { marginTop: 4 } },
                `${task.assignee ? shortId(task.assignee) : '未指派'} · ${attempts} 次尝试 · ${evidence} 条证据` +
                  (task.zone ? ` · ${task.zone}` : ''),
              ),
            )
          }),
        )
      : null,
    proposed.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '知识提案'), h('span', null, '采纳由队长决定'), h('i')),
          proposed.map((entry) =>
            h(
              'div',
              { key: entry.id, className: 'mt-card', style: { marginTop: 8 } },
              h(
                'div',
                { className: 'mt-team-h' },
                h('span', { className: 'mt-dot idle' }),
                h('b', null, entry.title),
                h('span', { className: 'mt-tag' }, '待采纳'),
                h('span', { className: 'mt-team-n' }, `${(entry.evidenceIds ?? []).length} 条证据`),
              ),
              h('div', { className: 'mt-muted-sm', style: { marginTop: 4 } }, entry.body),
            ),
          ),
        )
      : null,
    pending.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '待处理命令'), h('span', null, '队长 drain 之后才生效'), h('i')),
          h(
            'div',
            { className: 'mt-card', style: { marginTop: 8 } },
            pending.map((command) =>
              h(
                'div',
                { key: command.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, `${command.kind} · ${command.taskId}`),
                h('span', { className: 'mt-line-meta' }, command.fromMemberId ?? ''),
              ),
            ),
          ),
        )
      : null,
  )
}

  // ---- client/views/run-detail.js ----

/**
 * Run 详情：状态头、人类专属的「批准并开跑」两步确认、定义快照，以及**编排**。
 *
 * 编排是给队长看的那一屏：按依赖层级分组（同层可以并行），每张卡写状态、在谁手上，
 * 以及"建议派给谁、为什么"。建议来自 `rankCandidates`（`planRun` 复用同一份排序），
 * 所以面板推荐的和 `myteam_plan` 说的是同一件事——两条口径分叉时人会先信面板。
 */


function renderRunDetail({ h, run, snapshot, onBack, approval, actions }) {
  const row = (label, value) =>
    [h('dt', { key: `${label}-k` }, label), h('dd', { key: `${label}-v` }, value)]
  const map = run.taskMap ?? []
  const taskById = new Map((snapshot.board?.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const members = new Map((snapshot.members ?? []).map((member) => [member.id, member]))
  /** 成员在面板上写作「短号（角色）」，模型给的 id 太长，人只认角色名。 */
  const memberLabel = (id) => {
    const member = members.get(id)
    return member ? `${shortId(id)}（${member.instanceName || member.roleId || '成员'}）` : shortId(id)
  }
  const planned = run.status === 'planned'
  const plan = run.plan ?? null
  const totals = plan?.totals ?? null
  const layers = plan?.layers ?? []
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回运行'),
    h(
      'div',
      { className: 'mt-mcard-h', style: { marginBottom: 10 } },
      h('span', { className: statusDot(run.status) }),
      h('span', { className: 'mt-nm', style: { fontSize: 15 } }, run.id),
      h('span', { className: 'mt-tag' }, RUN_STATUS_ZH[run.status] ?? run.status),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `configRev ${run.configRev ?? '—'}`),
    ),
    planned
      ? h(
          'div',
          { className: 'mt-actions' },
          approval?.confirming
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: approval.busy,
                  onClick: () => approval.onApprove(run.id),
                },
                approval.busy ? '批准中…' : '确认批准（不可撤回）',
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: approval?.busy,
                  onClick: () => approval?.onAsk(run.id),
                },
                '批准并开跑',
              ),
          approval?.confirming
            ? h('button', { type: 'button', className: 'mt-btn', onClick: approval.onCancel }, '取消')
            : null,
          h('span', { className: 'mt-note' }, '批准后不能回到计划中；这一步只有人能点。'),
        )
      : null,
    approval?.error ? h('div', { className: 'mt-action-err' }, approval.error) : null,
    // 收口 / 终止：人拥有这两个动作（设计 02 §二）。它们不是"再喂一条指令给队长"——
    // 队长忘了收口时，Run 会永远停在 running，面板一直骗人。
    run.status === 'running' || run.status === 'planned'
      ? h(
          'div',
          { className: 'mt-actions', style: { marginTop: 10 } },
          ...(run.status === 'running'
            ? [
                actions?.pending?.runId === run.id && actions.pending.kind === 'close'
                  ? h(
                      'button',
                      { key: 'close-yes', type: 'button', className: 'mt-btn primary', disabled: actions.busy, onClick: () => actions.onConfirm('close', run.id) },
                      actions.busy ? '收口中…' : '确认收口',
                    )
                  : h(
                      'button',
                      { key: 'close', type: 'button', className: 'mt-btn', disabled: actions?.busy, onClick: () => actions?.onAsk('close', run.id) },
                      '收口（任务全 done 时）',
                    ),
              ]
            : []),
          actions?.pending?.runId === run.id && actions.pending.kind === 'cancel'
            ? h(
                'button',
                { key: 'cancel-yes', type: 'button', className: 'mt-btn primary', disabled: actions.busy, onClick: () => actions.onConfirm('cancel', run.id) },
                actions.busy ? '终止中…' : '确认终止（不可撤回）',
              )
            : h(
                'button',
                { key: 'cancel', type: 'button', className: 'mt-btn', disabled: actions?.busy, onClick: () => actions?.onAsk('cancel', run.id) },
                '终止这条 Run',
              ),
          actions?.pending?.runId === run.id
            ? h('button', { key: 'back', type: 'button', className: 'mt-btn', onClick: actions.onCancel }, '取消')
            : null,
          h('span', { className: 'mt-note' }, '任务与事件都会留着；收口要完成条件满足，终止要写原因。'),
        )
      : null,
    actions?.error ? h('div', { className: 'mt-action-err' }, actions.error) : null,
    h(
      'dl',
      { className: 'mt-dl' },
      row('团队', run.teamId ?? '—'),
      row('工作流', run.workflowId ?? '—'),
      row('定义 rev', String(run.workflowRevision ?? '—')),
      row('定义 hash', h('span', { className: 'mt-mono', style: { wordBreak: 'break-all' } }, run.workflowHash ?? '—')),
      row('完成条件', run.completionCondition || '（未写）'),
      row('完成条件 rev', String(run.completionRevision ?? '—')),
      row('创建 / 更新', `${timeOf(run.createdAt)} / ${timeOf(run.updatedAt)}`),
    ),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '编排'),
      h(
        'span',
        null,
        totals
          ? `已完成 ${totals.done}/${totals.total} · 待派 ${totals.ready} · 等依赖 ${totals.blocked} · 在跑 ${totals.running} · 待裁决 ${totals.gate}`
          : `${map.length} 个模板键`,
      ),
      h('i'),
    ),
    plan?.error ? h('div', { className: 'mt-action-err' }, `编排读不出来：${plan.error}`) : null,
    plan?.suggestionError
      ? h('div', { className: 'mt-action-err' }, `派活建议读不出来：${plan.suggestionError}`)
      : null,
    plan && layers.length > 0
      ? layers.map((layer) =>
          h(
            'div',
            { key: `layer-${layer.index}` },
            h(
              'div',
              { className: 'mt-layer' },
              h('b', null, `第 ${layer.index + 1} 层`),
              h('span', null, `${layer.tasks.length} 个${layer.tasks.length > 1 ? ' · 同一层可以并行' : ''}`),
              h('i'),
            ),
            h('div', { className: 'mt-cards' }, layer.tasks.map((task) => cardOf(task))),
          ),
        )
      : map.length === 0
        ? h('div', { className: 'mt-empty' }, '还没有任务映射。让队长用 myteam_workflow_apply 实例化。')
        : // 老快照没有 plan 时退回平铺的模板映射：宁可少画一层，也不编一个层级
          h(
            'div',
            { className: 'mt-runs' },
            map.map((entry) =>
              h(
                'div',
                { key: entry.templateKey, className: 'mt-card' },
                h('div', { className: 'mt-mono' }, entry.templateKey),
                h(
                  'div',
                  { className: 'mt-kws' },
                  (entry.taskIds ?? []).map((id) =>
                    h(
                      'span',
                      { key: id, className: 'mt-kw mt-mono' },
                      `${id} · ${STATUS_ZH[taskById.get(id)?.status] ?? taskById.get(id)?.status ?? '未找到'}`,
                    ),
                  ),
                ),
              ),
            ),
          ),
  )

  /** 一张任务卡：标题 / 状态、模板键与 zone、在谁手上、以及建议（只对 planned 有意义）。 */
  function cardOf(task) {
    return h(
      'div',
      { key: task.id, className: 'mt-card', style: { cursor: 'default' } },
      h(
        'div',
        { className: 'mt-mcard-h' },
        h('span', { className: 'mt-nm', style: { fontSize: 13 } }, task.title || task.id),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-tag' }, STATUS_ZH[task.status] ?? task.status),
      ),
      h(
        'div',
        { className: 'mt-kws' },
        task.templateKey ? h('span', { key: 'k', className: 'mt-kw mt-mono' }, task.templateKey) : null,
        task.zone ? h('span', { key: 'z', className: 'mt-kw mt-mono' }, task.zone) : null,
        task.roleId ? h('span', { key: 'r', className: 'mt-kw' }, task.roleId) : null,
        task.assignee ? h('span', { key: 'a', className: 'mt-kw' }, `在 ${memberLabel(task.assignee)}`) : null,
        ...(task.waitingFor ?? []).slice(0, 3).map((dep) => h('span', { key: `d-${dep}`, className: 'mt-kw mt-mono' }, `等 ${dep}`)),
      ),
      task.status === 'planned'
        ? h(
            'div',
            { className: 'mt-muted-sm', style: { marginTop: 6 } },
            task.suggestion
              ? `建议派给 ${memberLabel(task.suggestion.memberId)}${task.suggestion.reason ? ` — ${task.suggestion.reason}` : ''}`
              : task.noSuggestion
                ? `暂时没有合适的人：${task.noSuggestion}`
                : task.ready
                  ? '就绪，等人派'
                  : // 上游 ≤3 个时 chips 已经把 id 说全了，不重复一句"等 N 个"
                    (task.waitingFor ?? []).length > 3
                    ? `等 ${(task.waitingFor ?? []).length} 个上游完成`
                    : null,
          )
        : null,
    )
  }
}

  // ---- client/views/tasks.js ----

/**
 * 任务页：看板 / 泳道 / 依赖图三视图 + 新建任务指令表单。
 *
 * 视图状态（mode、连线、显示归档、表单展开）留在组件里，由入口执行；
 * 这里只负责渲染与回调：`onOpen(taskId)` 打开详情。
 */


/**
 * 任务页的"按 Run 筛选"是纯选择，抽出来单测：
 * `''` = 全部；`__none__` = 手建（不属于任何 Run）；其它 = 那条 Run 的 id。
 * @param {any[]} tasks
 * @param {string} runFilter
 */
function selectTasksForRun(tasks, runFilter) {
  if (runFilter === '') return tasks
  if (runFilter === '__none__') return tasks.filter((task) => !task.runId)
  return tasks.filter((task) => task.runId === runFilter)
}

function renderTasks({ h, snapshot, onOpen, useState, ui }) {
  const [mode, setMode] = useState('board')
  const [linkMode, setLinkMode] = useState(false)
  const [linkFrom, setLinkFrom] = useState(null)
  const [linkOutput, setLinkOutput] = useState('')
  const [linkCopied, setLinkCopied] = useState(false)
  const [creating, setCreating] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // 按 Run 筛：Run 多了以后，"这条链上还剩什么"是任务页最常问的问题。
  // 空串 = 全部；`__none__` = 不属于任何 Run 的手建任务。
  const [runFilter, setRunFilter] = useState('')
  const rawBoard = snapshot.board ?? { columns: {}, tasks: [] }
  const allTasks = rawBoard.tasks ?? []
  const runChoices = (snapshot.runs ?? []).map((run) => ({
    id: run.id,
    label: `${run.id} · ${run.workflowId ?? '（无工作流）'}`,
    count: allTasks.filter((task) => task.runId === run.id).length,
  }))
  const looseCount = allTasks.filter((task) => !task.runId).length
  const visibleTasks = selectTasksForRun(allTasks, runFilter).filter((task) => showArchived || !task.archivedAt)
  const visibleIds = new Set(visibleTasks.map((task) => task.id ?? task.taskId))
  const board = {
    ...rawBoard,
    tasks: visibleTasks,
    columns: Object.fromEntries(
      Object.entries(rawBoard.columns ?? {}).map(([bucket, ids]) => [bucket, ids.filter((id) => visibleIds.has(id))]),
    ),
  }
  const view = { ...snapshot, board }
  const byId = new Map((board.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const memberName = new Map((snapshot.members ?? []).map((m) => [m.id, m.instanceName || m.roleId]))
  const DOT = { ready: 'run', blocked: 'idle', running: 'run', gate: 'gate', done: 'idle', cancelled: 'idle' }
  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h('p', { className: 'mt-mem-sub' },
      h('span', null, `${(board.tasks ?? []).length} 个任务`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${(board.columns?.running ?? []).length} 个在跑`),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${(board.columns?.gate ?? []).length} 个待裁决`),
      h('span', { className: 'mt-grow' }),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 260 },
          value: runFilter,
          'aria-label': '按 Run 筛选',
          onChange: (event) => setRunFilter(event.target.value),
        },
        h('option', { value: '' }, `全部任务（${allTasks.length}）`),
        h('option', { value: '__none__' }, `未关联 Run（${looseCount}）`),
        runChoices.map((run) => h('option', { key: run.id, value: run.id }, `${run.label}（${run.count}）`)),
      ),
      h(
        'button',
        {
          type: 'button',
          className: `mt-btn${showArchived ? ' primary' : ''}`,
          onClick: () => setShowArchived(!showArchived),
        },
        showArchived ? '隐藏归档' : `显示归档${(rawBoard.tasks ?? []).some((task) => task.archivedAt) ? `（${(rawBoard.tasks ?? []).filter((task) => task.archivedAt).length}）` : ''}`,
      ),
      h('button', { type: 'button', className: 'mt-btn primary', onClick: () => setCreating(!creating) }, creating ? '收起表单' : '新建任务'),
      h('button', { type: 'button', className: `mt-btn${mode === 'board' ? ' primary' : ''}`, onClick: () => setMode('board') }, '看板'),
      h('button', { type: 'button', className: `mt-btn${mode === 'lanes' ? ' primary' : ''}`, onClick: () => setMode('lanes') }, '泳道'),
      h('button', { type: 'button', className: `mt-btn${mode === 'graph' ? ' primary' : ''}`, onClick: () => setMode('graph') }, '依赖图'),
      mode === 'graph'
        ? h(
            'button',
            {
              type: 'button',
              className: `mt-btn${linkMode ? ' primary' : ''}`,
              onClick: () => {
                setLinkMode(!linkMode)
                setLinkFrom(null)
                setLinkOutput('')
              },
            },
            linkMode ? '退出连线' : '连线',
          )
        : null,
    ),
    creating ? renderTaskNewForm({ h, useState, onClose: () => setCreating(false) }) : null,
    linkOutput
      ? h(
          'div',
          { className: 'mt-state-card', style: { marginTop: 12 } },
          h('p', { className: 'mt-muted-sm', style: { margin: 0 } }, '面板只生成指令：发给队长后由 myteam_task_dep 写依赖。'),
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, linkOutput),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 8 } },
            h(
              'button',
              {
                type: 'button',
                className: 'mt-btn',
                onClick: async () => {
                  try {
                    await navigator.clipboard.writeText(linkOutput)
                    setLinkCopied(true)
                  } catch {
                    setLinkCopied(false)
                  }
                },
              },
              linkCopied ? '已复制' : '复制指令',
            ),
            h('button', { type: 'button', className: 'mt-btn', onClick: () => setLinkOutput('') }, '收起'),
          ),
        )
      : null,
    mode === 'graph'
      ? TaskGraph({
          h,
          snapshot: view,
          onOpen,
          linkMode,
          selectedId: linkFrom,
          onPick: (id) => {
            if (linkFrom === null) {
              setLinkFrom(id)
              return
            }
            if (linkFrom === id) {
              setLinkFrom(null)
              return
            }
            setLinkOutput(
              `请调用 myteam_task_dep，参数如下：\n${JSON.stringify({ taskId: id, dep: linkFrom, action: 'add' }, null, 2)}`,
            )
            setLinkCopied(false)
            setLinkFrom(null)
          },
        })
      : mode === 'lanes'
        ? TaskLanes({ h, snapshot: view, onOpen })
        : h(
            'div',
            { className: 'mt-cols', style: { marginTop: 12 } },
            BUCKETS.map(([bucket, label]) => {
              const ids = board.columns?.[bucket] ?? []
              return h(
                'div',
                { key: bucket, className: 'mt-col' },
                h(
                  'div',
                  { className: 'mt-col-h' },
                  h('span', { className: `mt-dot ${DOT[bucket] ?? 'idle'}` }),
                  h('span', null, label),
                  h('span', { className: 'mt-col-n' }, String(ids.length)),
                ),
                ids.length === 0
                  ? h('div', { className: 'mt-empty', style: { padding: 0, fontSize: 12 } }, '—')
                  : ids.map((id) => {
                      const task = byId.get(id) ?? {}
                      const who = task.assignee ? memberName.get(task.assignee) : null
                      const waiting = task.waitingFor ?? []
                      return h(
                        'button',
                        { key: id, type: 'button', className: 'mt-task', onClick: () => onOpen(id), style: { textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit', cursor: 'pointer' } },
                        h(
                          'div',
                          { className: 'mt-task-h' },
                          h('span', { className: 'mt-mono' }, shortId(id)),
                          task.archivedAt ? h('span', { className: 'mt-tag' }, '已归档') : null,
                          // 模板键：一眼看出这张卡来自哪条工作流（Run 详情里也有同样的键）
                          task.templateKey ? h('span', { className: 'mt-tag mt-mono' }, task.templateKey) : null,
                          task.zone ? h('span', { className: 'mt-tag' }, task.zone) : null,
                        ),
                        h('div', { className: 'mt-t1' }, task.title ?? id),
                        h('div', { className: 'mt-task-m' }, who ? `负责人：${who}` : '未指派'),
                        waiting.length > 0
                          ? h('div', { className: 'mt-dep' }, `等 ${waiting.map((dep) => shortId(dep)).join('、')}`)
                          : null,
                        // 派活失败过：把它写在卡上，否则"一直不动"看起来像"从来没人派"
                        task.lastDispatchFailure
                          ? h(
                              'div',
                              { className: 'mt-dep', style: { opacity: 0.9 } },
                              `上次派活失败：${String(task.lastDispatchFailure.reason).slice(0, 40)}${String(task.lastDispatchFailure.reason).length > 40 ? '…' : ''}`,
                            )
                          : null,
                      )
                    }),
              )
            }),
          ),
  )
}

function TaskLanes({ h, snapshot, onOpen }) {
  const tasks = snapshot.board?.tasks ?? []
  const members = snapshot.members ?? []
  const lanes = [
    ...members.map((member) => ({
      key: member.id,
      label: member.instanceName || member.roleId,
      sub: member.roleId,
    })),
    { key: '__none', label: '未指派', sub: '' },
  ]
  const inCell = (lane, bucket) =>
    tasks.filter(
      (task) => (lane.key === '__none' ? !task.assignee : task.assignee === lane.key) && task.view === bucket,
    )

  return h(
    'div',
    { className: 'mt-lanes' },
    h('div', { className: 'mt-lane-head' }, '成员'),
    BUCKETS.map(([bucket, label]) =>
      h(
        'div',
        { key: `h-${bucket}`, className: 'mt-lane-head' },
        label,
        h('span', { className: 'mt-col-n' }, String(tasks.filter((task) => task.view === bucket).length)),
      ),
    ),
    lanes.flatMap((lane) => [
      h(
        'div',
        { key: `${lane.key}-who`, className: 'mt-lane-who' },
        h('span', { className: 'mt-av' }, String(lane.label).slice(0, 1)),
        h(
          'div',
          { style: { minWidth: 0 } },
          h('div', { className: 'mt-nm' }, lane.label),
          lane.sub ? h('div', { className: 'mt-muted-sm' }, lane.sub) : null,
        ),
      ),
      ...BUCKETS.map(([bucket]) => {
        const list = inCell(lane, bucket)
        return h(
          'div',
          { key: `${lane.key}-${bucket}`, className: 'mt-lane-cell' },
          list.length === 0
            ? h('span', { className: 'mt-muted-sm' }, '—')
            : list.map((task) =>
                h(
                  'button',
                  {
                    key: task.id,
                    type: 'button',
                    className: 'mt-task',
                    style: { textAlign: 'left', width: '100%', font: 'inherit', color: 'inherit', cursor: 'pointer', marginBottom: 4 },
                    onClick: () => onOpen(task.id),
                  },
                  h('div', { className: 'mt-t1' }, task.title ?? task.id),
                  h('div', { className: 'mt-task-m' }, task.zone ? `zone ${task.zone}` : '无 zone'),
                ),
              ),
        )
      }),
    ]),
  )
}

function TaskGraph({ h, snapshot, onOpen, linkMode, selectedId, onPick }) {
  const tasks = snapshot.board?.tasks ?? []
  if (tasks.length === 0) return h('div', { className: 'mt-empty' }, '还没有任务。')

  const byId = new Map(tasks.map((task) => [task.id, task]))
  const memo = new Map()
  /** @param {any} task @param {Set<string>} seen */
  const levelOf = (task, seen) => {
    if (memo.has(task.id)) return memo.get(task.id)
    if (seen.has(task.id)) return 0
    seen.add(task.id)
    const deps = (task.deps ?? []).filter((dep) => byId.has(dep))
    const level = deps.length === 0 ? 0 : Math.max(...deps.map((dep) => levelOf(byId.get(dep), seen))) + 1
    memo.set(task.id, level)
    return level
  }

  /** @type {any[][]} */
  const levels = []
  for (const task of tasks) {
    const level = levelOf(task, new Set())
    if (!levels[level]) levels[level] = []
    levels[level].push(task)
  }

  const NODE_W = 176
  const NODE_H = 54
  const GAP_X = 96
  const GAP_Y = 26
  const PAD = 20
  /** @type {Map<string, {x:number,y:number}>} */
  const pos = new Map()
  levels.forEach((list, level) => {
    list.forEach((task, row) => {
      pos.set(task.id, { x: PAD + level * (NODE_W + GAP_X), y: PAD + row * (NODE_H + GAP_Y) })
    })
  })
  const rows = Math.max(1, ...levels.map((list) => list.length))
  const width = PAD * 2 + levels.length * NODE_W + Math.max(0, levels.length - 1) * GAP_X
  const height = PAD * 2 + rows * NODE_H + Math.max(0, rows - 1) * GAP_Y

  const edges = []
  for (const task of tasks) {
    for (const dep of task.deps ?? []) {
      const from = pos.get(dep)
      const to = pos.get(task.id)
      if (!from || !to) continue
      const x1 = from.x + NODE_W
      const y1 = from.y + NODE_H / 2
      const x2 = to.x
      const y2 = to.y + NODE_H / 2
      const mid = (x1 + x2) / 2
      edges.push(`M${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`)
    }
  }

  const shortTitle = (title) => (title.length > 12 ? `${title.slice(0, 12)}…` : title)

  return h(
    'div',
    { className: 'mt-graph-wrap' },
    h(
      'svg',
      { className: 'mt-graph', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': '任务依赖图' },
      h(
        'defs',
        null,
        h(
          'marker',
          { id: 'mt-arrow', markerWidth: 8, markerHeight: 8, refX: 6, refY: 3, orient: 'auto' },
          h('path', { d: 'M0,0 L6,3 L0,6 z', fill: 'currentColor' }),
        ),
      ),
      edges.map((d, i) => h('path', { key: `e${i}`, d, className: 'mt-graph-edge', markerEnd: 'url(#mt-arrow)' })),
      levels.flatMap((list) =>
        list.map((task) => {
          const point = pos.get(task.id)
          const tone = task.status === 'done' ? 'ok' : task.view === 'gate' ? 'gate' : task.view === 'running' ? 'run' : 'idle'
          return h(
            'g',
            {
              key: task.id,
              transform: `translate(${point.x} ${point.y})`,
              className: `mt-graph-node${selectedId === task.id ? ' selected' : ''}`,
              role: 'button',
              tabIndex: 0,
              onClick: () => (linkMode ? onPick(task.id) : onOpen(task.id)),
            },
            h('rect', { width: NODE_W, height: NODE_H, rx: 10, className: `mt-graph-box ${tone}` }),
            h('circle', { cx: 14, cy: 18, r: 4, className: `mt-graph-dot ${tone}` }),
            h('text', { x: 24, y: 22, className: 'mt-graph-id' }, shortId(task.id)),
            h('text', { x: 24, y: 42, className: 'mt-graph-title' }, shortTitle(task.title ?? '')),
          )
        }),
      ),
    ),
    h(
      'p',
      { className: 'mt-muted-sm', style: { marginTop: 8 } },
      linkMode
        ? '连线模式：点两个节点——第二个依赖第一个；再点同一个节点取消'
        : `${tasks.length} 个任务 · 依赖从左到右 · 点一个节点看详情`,
    ),
  )
}

function renderTaskNewForm({ h, useState, onClose }) {
  const [title, setTitle] = useState('')
  const [acceptance, setAcceptance] = useState('')
  const [zone, setZone] = useState('')
  const [priority, setPriority] = useState('1')
  const [deps, setDeps] = useState('')
  const [generated, setGenerated] = useState('')
  const [copied, setCopied] = useState(false)

  const field = (label, node) => h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, label), node)

  const generate = () => {
    const lines = acceptance
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    if (title.trim() === '') return setGenerated('（先填标题）')
    if (lines.length === 0) return setGenerated('（至少写一条验收标准——没有它任务永远不能被完成）')
    /** @type {Record<string, unknown>} */
    const payload = { title: title.trim(), acceptance: lines, priority: Number(priority) }
    if (zone.trim() !== '') payload.zone = zone.trim()
    const dependencyIds = deps
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '')
    if (dependencyIds.length > 0) payload.deps = dependencyIds
    setGenerated(`请调用 myteam_task_create，参数如下：\n${JSON.stringify(payload, null, 2)}`)
    setCopied(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(generated)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return h(
    'div',
    { className: 'mt-state-card', style: { marginTop: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, '新建任务'),
      h('span', { className: 'mt-grow' }),
      h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
    ),
    h(
      'p',
      { className: 'mt-muted-sm', style: { marginTop: 6, lineHeight: 1.7 } },
      '面板不能替模型调工具。填好之后点「生成指令」，把那段发给队长，它会用 myteam_task_create 建任务——所以这里生成的是「指令」，不是一次假提交。',
    ),
    h(
      'div',
      { className: 'mt-form' },
      field('标题', h('input', { className: 'mt-input', value: title, onChange: (event) => setTitle(event.target.value), placeholder: '例如：结算页边界草案' })),
      field(
        '验收标准（一行一条）',
        h('textarea', {
          className: 'mt-input',
          rows: 3,
          value: acceptance,
          onChange: (event) => setAcceptance(event.target.value),
          placeholder: '能被派活\n完成后有证据',
        }),
      ),
      field('zone（可空）', h('input', { className: 'mt-input', value: zone, onChange: (event) => setZone(event.target.value), placeholder: '例如：smoke' })),
      field(
        '优先级',
        h(
          'select',
          { className: 'mt-input', value: priority, onChange: (event) => setPriority(event.target.value) },
          h('option', { value: '0' }, 'P0'),
          h('option', { value: '1' }, 'P1'),
          h('option', { value: '2' }, 'P2'),
        ),
      ),
      field('依赖（逗号分隔，可空）', h('input', { className: 'mt-input', value: deps, onChange: (event) => setDeps(event.target.value), placeholder: 'task-1-xxxx' })),
    ),
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 10 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
    ),
    generated
      ? h(
          'div',
          null,
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, generated),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 8 } },
            h('button', { type: 'button', className: 'mt-btn', onClick: copy }, copied ? '已复制' : '复制指令'),
          ),
        )
      : null,
  )
}

  // ---- client/views/task-detail.js ----

/**
 * 任务详情：验收标准、发布卡（done 时）、证据、尝试、裁决历史、裁决卡（gate 时）、依赖。
 *
 * 所有动作都只生成指令（`myteam_review` / `myteam_effect_request`），面板不替模型调工具。
 */


function renderVerdictPanel({ h, task, useState }) {
  const attempts = task.attempts ?? []
  const latest = attempts.length > 0 ? attempts[attempts.length - 1] : null
  const [attemptId, setAttemptId] = useState(latest?.id ?? '')
  const [outcome, setOutcome] = useState('pass')
  const [note, setNote] = useState('')
  const [output, setOutput] = useState('')
  const [copied, setCopied] = useState(false)

  const generate = () => {
    if (attemptId.trim() === '') return setOutput('（先填 attemptId——裁决必须指向某一次尝试）')
    if (note.trim() === '') return setOutput('（写一句理由：fail 没有理由，成员只能靠猜）')
    setOutput(
      `请调用 myteam_review，参数如下：\n${JSON.stringify(
        { taskId: task.id, attemptId: attemptId.trim(), outcome, note: note.trim() },
        null,
        2,
      )}`,
    )
    setCopied(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '裁决'),
      h('span', null, '任务在门禁上'),
      h('i'),
    ),
    h(
      'div',
      { className: 'mt-state-card' },
      h(
        'p',
        { className: 'mt-muted-sm', style: { lineHeight: 1.7 } },
        '裁决是队长的动作：面板只生成指令。pass 之后任务还停在门禁，要再 complete 才算完成；fail 会把它退回池子里。',
      ),
      h(
        'div',
        { className: 'mt-form' },
        h(
          'label',
          { className: 'mt-field' },
          h('span', { className: 'mt-field-k' }, 'attemptId'),
          h('input', { className: 'mt-input', value: attemptId, onChange: (event) => setAttemptId(event.target.value) }),
        ),
        h(
          'label',
          { className: 'mt-field' },
          h('span', { className: 'mt-field-k' }, '结论'),
          h(
            'select',
            { className: 'mt-input', value: outcome, onChange: (event) => setOutcome(event.target.value) },
            h('option', { value: 'pass' }, 'pass · 通过'),
            h('option', { value: 'fail' }, 'fail · 退回'),
            h('option', { value: 'blocked' }, 'blocked · 卡住'),
          ),
        ),
        h(
          'label',
          { className: 'mt-field', style: { gridColumn: '1 / -1' } },
          h('span', { className: 'mt-field-k' }, '理由（必填）'),
          h('textarea', { className: 'mt-input', rows: 2, value: note, onChange: (event) => setNote(event.target.value), placeholder: '例如：证据只覆盖了正常路径，缺边界用例' }),
        ),
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 10 } },
        h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成裁决指令'),
      ),
      output
        ? h(
            'div',
            null,
            h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, output),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 8 } },
              h('button', { type: 'button', className: 'mt-btn', onClick: copy }, copied ? '已复制' : '复制指令'),
            ),
          )
        : null,
    ),
  )
}

function renderTaskDetail({ h, task, members, onBack, useState, ui, onOpenRun }) {
  const [releaseVersion, setReleaseVersion] = useState('')
  const [releaseOutput, setReleaseOutput] = useState('')
  const [releaseCopied, setReleaseCopied] = useState(false)
  // 派活失败后的「重新派活」指令（面板只生成指令，不替队长调工具）
  const [redispatch, setRedispatch] = useState('')
  const attempts = task.attempts ?? []
  const evidence = task.evidence ?? []
  const verdicts = task.verdicts ?? []
  const byAttempt = new Map()
  for (const item of evidence) {
    const key = item.attemptId ?? '（无 attempt）'
    if (!byAttempt.has(key)) byAttempt.set(key, [])
    byAttempt.get(key).push(item)
  }
  const memberName = new Map((members ?? []).map((member) => [member.id, member.instanceName || member.roleId]))
  const who = task.assignee ? memberName.get(task.assignee) ?? task.assignee : '未指派'

  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回任务'),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          task.title ?? task.id,
          h('span', { className: 'mt-tag' }, STATUS_ZH[task.status] ?? task.status),
          task.priority !== null && task.priority !== undefined ? h('span', { className: 'mt-tag' }, `P${task.priority}`) : null,
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, task.id),
          h('i', { className: 'mt-sep' }),
          h('span', null, task.zone ? `zone ${task.zone}` : '（无 zone）'),
          h('i', { className: 'mt-sep' }),
          h('span', null, `负责人 ${who}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${attempts.length} 次尝试`),
          // 来源：任务从哪条工作流模板铺出来的。成员在工单里看得到，人在面板上看不到就是缺了一角。
          task.templateKey
            ? h('i', { className: 'mt-sep' })
            : null,
          task.templateKey
            ? h('span', { className: 'mt-mono' }, `来自模板 ${task.templateKey}`)
            : null,
          task.runId && typeof onOpenRun === 'function'
            ? h(
                'button',
                { type: 'button', className: 'mt-ibtn', style: { marginLeft: 6 }, onClick: () => onOpenRun(task.runId) },
                '看 Run',
              )
            : task.runId
              ? h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `Run ${shortId(task.runId)}`)
              : null,
        ),
      ),
    ),
    (task.dispatchFailures ?? []).length > 0
      ? h(
          'div',
          null,
          h(
            'div',
            { className: 'mt-layer' },
            h('b', null, '派活记录'),
            h('span', null, `${task.dispatchFailures.length} 次没送到`),
            h('i'),
          ),
          h(
            'div',
            { className: 'mt-card', style: { marginTop: 8 } },
            task.dispatchFailures.map((item, index) =>
              h(
                'div',
                { key: index, className: 'mt-line' },
                h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, `${item.memberId ?? '—'} · ${item.reason}`),
                h('span', { className: 'mt-line-meta' }, timeOf(item.at)),
              ),
            ),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 10 } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn',
                  onClick: () => {
                    const latest = task.dispatchFailures[task.dispatchFailures.length - 1]
                    setRedispatch(
                      `请调用 myteam_task_assign，参数如下：\n${JSON.stringify(
                        {
                          taskId: task.id,
                          memberId: latest?.memberId ?? '（换一个成员）',
                          brief: '（重派：上一次投递失败，原因见任务详情；先确认成员会话可用）',
                        },
                        null,
                        2,
                      )}`,
                    )
                  },
                },
                '重新派活（生成指令）',
              ),
            ),
            redispatch ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, redispatch) : null,
          ),
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '验收标准'), h('span', null, `${(task.acceptance ?? []).length} 条`), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      (task.acceptance ?? []).length === 0
        ? h('span', { className: 'mt-muted-sm' }, '（没有验收标准——不应该出现：创建时至少要求一条）')
        : (task.acceptance ?? []).map((item, index) =>
            h('div', { key: index, className: 'mt-ac' }, h('span', { className: 'mt-dot idle' }), h('span', null, item)),
          ),
    ),
    task.status === 'done'
      ? h(
          'section',
          { className: 'mt-team', style: { marginTop: 12 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '发布'),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-muted-sm' }, '发布是一次外部副作用，走 Effect 回执；面板只生成指令'),
          ),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '同一个 requestKey + 同一份 payload 只会登记一次：重复发不会重复部署。回执状态：requested → accepted → completed / failed。',
          ),
          h(
            'div',
            { className: 'mt-form' },
            h(
              'label',
              { className: 'mt-field' },
              h('span', { className: 'mt-field-k' }, '发布版本（写进 payload）'),
              h('input', {
                className: 'mt-input',
                value: releaseVersion,
                placeholder: 'v0.1.0',
                onChange: (event) => setReleaseVersion(event.target.value),
              }),
            ),
          ),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 10 } },
            h(
              'button',
              {
                type: 'button',
                className: 'mt-btn primary',
                onClick: () => {
                  const version = releaseVersion.trim() || 'v0.1.0'
                  // requestKey 落存储表的键，只允许 [A-Za-z0-9_-]；版本号里的点要换掉
                  const requestKey = `release_${task.id}_${version.replace(/[^A-Za-z0-9_-]/g, '_')}`
                  setReleaseOutput(
                    `请调用 myteam_effect_request，参数如下：\n${JSON.stringify(
                      { requestKey, payload: { taskId: task.id, version } },
                      null,
                      2,
                    )}\n\n外部动作做完后调用 myteam_effect_settle 收口（requestKey 同上，status: accepted → completed / failed）。`,
                  )
                  setReleaseCopied(false)
                },
              },
              '生成发布指令',
            ),
            releaseOutput
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'mt-btn',
                    onClick: async () => {
                      try {
                        await navigator.clipboard.writeText(releaseOutput)
                        setReleaseCopied(true)
                      } catch {
                        setReleaseCopied(false)
                      }
                    },
                  },
                  releaseCopied ? '已复制' : '复制指令',
                )
              : null,
          ),
          releaseOutput
            ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, releaseOutput)
            : null,
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '验证证据'), h('span', null, `${evidence.length} 条`), h('i')),
    evidence.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有证据。没有证据的任务不能被完成。')
      : [...byAttempt.entries()].map(([attemptId, list]) =>
          h(
            'div',
            { key: attemptId, className: 'mt-card', style: { marginTop: 8 } },
            h('div', { className: 'mt-mono', style: { marginBottom: 4 } }, attemptId),
            list.map((item) =>
              h(
                'div',
                { key: item.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal', overflow: 'visible' } }, `${item.kind ?? 'note'} · ${item.summary ?? ''}`),
                h('span', { className: 'mt-line-meta' }, item.id),
              ),
            ),
          ),
        ),
    h('div', { className: 'mt-layer' }, h('b', null, '尝试'), h('span', null, `${attempts.length} 次`), h('i')),
    attempts.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有尝试。')
      : h(
          'div',
          { className: 'mt-card' },
          attempts.map((attempt) =>
            h(
              'div',
              { key: attempt.id, className: 'mt-line' },
              h('span', { className: 'mt-line-tx' }, `${attempt.id} · 第 ${attempt.generation ?? '—'} 代`),
              h('span', { className: 'mt-line-meta' }, attempt.outcome ?? '在跑'),
            ),
          ),
        ),
    verdicts.length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '裁决'), h('span', null, `${verdicts.length} 条`), h('i')),
          h(
            'div',
            { className: 'mt-card' },
            verdicts.map((verdict, index) =>
              h(
                'div',
                { key: index, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, verdict.note || '（没有说明）'),
                h('span', { className: 'mt-line-meta' }, verdict.outcome ?? '—'),
              ),
            ),
          ),
        )
      : null,
    task.status === 'gate' ? renderVerdictPanel({ h, task, useState }) : null,
    h('div', { className: 'mt-layer' }, h('b', null, '依赖'), h('span', null, `${(task.deps ?? []).length} 个`), h('i')),
    (task.deps ?? []).length === 0
      ? h('div', { className: 'mt-muted-sm' }, '没有依赖（可以直接开工）')
      : h(
          'div',
          { className: 'mt-card' },
          (task.deps ?? []).map((dep) =>
            h(
              'div',
              { key: dep, className: 'mt-line' },
              h('span', { className: 'mt-line-tx' }, dep),
              h('span', { className: 'mt-line-meta' }, shortId(dep)),
            ),
          ),
        ),
  )
}

  // ---- client/views/runs.js ----

/**
 * 运行列表：每个 Run 一张卡（状态 / 工作流 / 完成条件 / 进度 / 三个 rev）。
 * 详情在 `run-detail.js`；这里只负责列表与 `onOpen(runId)`。
 */


function renderRuns({ h, snapshot, onOpen, ui }) {
  const runs = snapshot.runs ?? []
  const taskById = new Map((snapshot.board?.tasks ?? []).map((task) => [task.id ?? task.taskId, task]))
  const running = runs.filter((run) => run.status === 'running').length
  const planned = runs.filter((run) => run.status === 'planned').length

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    runs.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有 Run。让队长在会话里调用 myteam_run_create。')
      : h(
          'div',
          null,
          h(
            'p',
            { className: 'mt-mem-sub' },
            h('span', null, `${runs.length} 个 Run`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${running} 个进行中`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${planned} 个待批准`),
          ),
          h(
            'div',
            { className: 'mt-runs', style: { marginTop: 12 } },
            runs.map((run) => {
              const mappedIds = [...new Set((run.taskMap ?? []).flatMap((entry) => entry.taskIds ?? []))]
              // 有编排就近用它的口径（和详情页同一份），没有才退回按 taskMap 数
              const totals = run.plan?.totals ?? null
              const done = totals ? totals.done : mappedIds.filter((id) => taskById.get(id)?.status === 'done').length
              const total = totals ? totals.total : mappedIds.length
              const pct = total > 0 ? Math.round((done / total) * 100) : 0
              return h(
                'button',
                {
                  key: run.id,
                  type: 'button',
                  className: 'mt-card mt-run',
                  onClick: () => onOpen(run.id),
                  style: { textAlign: 'left', width: '100%' },
                },
                h(
                  'div',
                  { className: 'mt-mcard-h' },
                  h('span', { className: statusDot(run.status) }),
                  h('span', { className: 'mt-nm' }, run.id),
                  h('span', { className: 'mt-tag' }, RUN_STATUS_ZH[run.status] ?? run.status),
                  h('span', { className: 'mt-grow' }),
                  h(
                    'span',
                    { className: 'mt-mono', style: { opacity: 0.7, maxWidth: '42%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                    run.workflowId,
                  ),
                ),
                h('p', { className: 'mt-purpose', title: run.completionCondition }, run.completionCondition || '（未写完成条件）'),
                h('div', { className: 'mt-progress' }, h('i', { style: { width: `${pct}%` } })),
                h(
                  'div',
                  { className: 'mt-run-meta' },
                  h('span', null, `${done} / ${total} 完成`),
                  totals && totals.ready > 0 ? h('span', null, `${totals.ready} 个待派`) : null,
                  h('span', null, `定义 rev ${run.workflowRevision ?? '—'}`),
                  h('span', null, `完成条件 rev ${run.completionRevision ?? '—'}`),
                  h('span', null, `configRev ${run.configRev ?? '—'}`),
                ),
              )
            }),
          ),
        ),
  )
}

  // ---- client/views/team.js ----

/**
 * 团队页 + 成员卡 + 成员详情 + 名册树 + 临时子代理区。
 *
 * 成员卡整卡可点（进详情），名册树按 parentId 递归；子代理区只列"宿主当前加载的会话"，
 * 不编父子关系（宿主 API 要 exact live caller）。
 */


function MemberCard({ h, member, onOpen, ui }) {
  const role = member.role
  const name = member.instanceName || member.roleId
  return h(
    'button',
    {
      type: 'button',
      className: 'mt-mcard',
      onClick: () => onOpen(member.id),
      'aria-label': `${name} · ${role?.name ?? member.roleId}`,
    },
    h(
      'div',
      { className: 'mt-mcard-h' },
      h('span', { className: 'mt-av' }, name.slice(0, 1)),
      h('span', { className: 'mt-nm' }, name),
      h('span', { className: 'mt-dchip' }, `d${member.depth}`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status),
    ),
    h(
      'div',
      { className: 'mt-doing' },
      h('span', { className: statusDot(member.doing?.status ?? member.status) }),
      h(
        'span',
        { className: 'mt-t' },
        member.doing ? `${member.doing.id} · ${member.doing.title}` : '空闲 · 没有在手任务',
      ),
    ),
    h('p', { className: 'mt-purpose' }, role?.purpose || '（角色定义未读到，职责未知）'),
    h(
      'div',
      { className: 'mt-cap' },
      h(ui.ChipRow, { k: '工具', items: role?.allow ?? [], mono: true }),
      h(ui.ChipRow, { k: 'Skill', items: role?.skills ?? [] }),
      h(
        'div',
        { className: 'mt-cap-row' },
        h('span', { className: 'mt-cap-k' }, '写集'),
        h(
          'span',
          { className: 'mt-cap-v' },
          member.patterns.length === 0
            ? h('span', { className: 'mt-cap-more' }, '只读（写集为空）')
            : member.patterns
                .slice(0, 2)
                .map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          member.patterns.length > 2
            ? h(
                'span',
                { className: 'mt-cap-more', title: member.patterns.join('、') },
                `…${member.patterns.length - 2}`,
              )
            : null,
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-foot' },
      h('span', null, `gen ${member.generation ?? '—'} · ${member.children} 子成员`),
      member.roleHash ? h('span', null, `hash ${String(member.roleHash).slice(0, 4)}…`) : null,
      h('span', { className: 'mt-go' }, '查看 ›'),
    ),
  )
}

function RosterTree({ h, snapshot, teams, onOpen }) {
  const members = snapshot.members ?? []
  return h(
    'div',
    null,
    teams.map((team) => {
      const roster = members.filter((member) => member.teamId === team.id)
      const subs = roster.filter((member) => member.parentId).length
      const ids = new Set(roster.map((member) => member.id))
      const roots = roster.filter((member) => !member.parentId || !ids.has(member.parentId))

      /** @param {any} member @returns {any[]} */
      const row = (member) => {
        const name = member.instanceName || member.roleId
        const kids = roster.filter((child) => child.parentId === member.id)
        return [
          h(
            'div',
            { key: member.id, className: `mt-tr d${member.depth}`, onClick: () => onOpen(member.id) },
            h('span', { className: 'mt-av' }, name.slice(0, 1)),
            h('span', { className: 'mt-nm' }, name),
            h('span', { className: 'mt-tag' }, member.depth >= 2 ? `d${member.depth} · 硬上限` : `d${member.depth}`),
            member.status !== 'active' && member.status !== 'paused'
              ? h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status)
              : null,
            h(
              'span',
              { className: 'mt-tr-meta' },
              member.doing ? `${member.doing.id} · ${member.doing.title}` : '空闲',
              kids.length > 0 ? ` · ${kids.length} 个子成员` : '',
            ),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-mono mt-muted-sm' }, member.patterns[0] ?? '只读'),
          ),
          ...kids.flatMap((child) => row(child)),
        ]
      }

      return h(
        'section',
        { key: team.id, className: 'mt-team' },
        h(
          'div',
          { className: 'mt-team-h' },
          h('span', { className: 'mt-dot run' }),
          h('b', null, team.name || team.id),
          h('span', { className: 'mt-team-n' }, `${roster.length} 名成员 · 含 ${subs} 子`),
        ),
        h(
          'div',
          { className: 'mt-tree' },
          h(
            'div',
            { className: 'mt-tr d0' },
            h('span', { className: 'mt-av' }, (team.name || team.id).slice(0, 1)),
            h('span', { className: 'mt-nm' }, '队长位置'),
            h('span', { className: 'mt-tag' }, 'd0'),
            h(
              'span',
              { className: 'mt-tr-meta' },
              `位置，不是角色或成员 · gen ${team.captain?.generation ?? '—'} · ${STATUS_ZH[team.captain?.status] ?? team.captain?.status ?? '未知'}`,
            ),
          ),
          ...roots.flatMap((member) => row(member)),
        ),
      )
    }),
  )
}

function Subagents({ h, items, onLoadLog, useState }) {
  const [openId, setOpenId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [logs, setLogs] = useState({})
  const open = async (sessionId) => {
    if (openId === sessionId) {
      setOpenId(null)
      return
    }
    setOpenId(sessionId)
    if (logs[sessionId]) return
    setBusyId(sessionId)
    try {
      const result = await onLoadLog(sessionId)
      setLogs((prev) => ({ ...prev, [sessionId]: result }))
    } finally {
      setBusyId(null)
    }
  }
  return h(
    'section',
    { className: 'mt-team', style: { marginTop: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, '子代理'),
      h('span', { className: 'mt-tag' }, `${items.length} 个在跑`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '宿主只列当前加载的会话；成员在名册里，这里不重复'),
    ),
    items.length === 0
      ? h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, '没有正在加载的子代理会话。')
      : h(
          'div',
          { style: { marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 } },
          items.map((item) =>
            h(
              'div',
              { key: item.sessionId },
              h(
                'div',
                { className: 'mt-actions', style: { alignItems: 'center' } },
                h('span', { className: 'mt-tag mt-mono' }, item.sessionId),
                item.preset ? h('span', { className: 'mt-tag' }, item.preset) : null,
                item.cwd ? h('span', { className: 'mt-muted-sm', title: item.cwd }, item.cwd.length > 40 ? `…${item.cwd.slice(-38)}` : item.cwd) : null,
                h('span', { className: 'mt-grow' }),
                h('button', { type: 'button', className: 'mt-btn', onClick: () => open(item.sessionId) }, openId === item.sessionId ? '收起记录' : '看记录'),
              ),
              openId === item.sessionId
                ? h(
                    'div',
                    { style: { marginTop: 6 } },
                    busyId === item.sessionId
                      ? h('p', { className: 'mt-muted-sm' }, '正在读…')
                      : logs[item.sessionId]?.error
                        ? h('p', { className: 'mt-muted-sm' }, `读不到：${logs[item.sessionId].error}`)
                        : h(
                            'pre',
                            { className: 'mt-pre', style: { maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap' } },
                            (logs[item.sessionId]?.lines ?? []).join('\n') || '没有记录',
                          ),
                  )
                : null,
            ),
          ),
        ),
  )
}

/**
 * 新建团队向导：三种入口共用一个表单。
 *
 * - 手动：只生成 `myteam_create_team`；
 * - 蓝图：把蓝图 roster 展开成「角色 × 数量 + zone 勾选」，生成 create + appoint 序列
 *   （复用 `buildBlueprintInstructions`，与全局库的「用蓝图建队」同一份逻辑）；
 * - 全局角色：P2 才做，这里先占位并说明，不假装可用。
 *
 * 面板仍然只生成指令，不替模型调队长工具（actor 是 captain）。
 */
function TeamWizard({ h, snapshot, initial, onClose, useState }) {
  const zoneMap = snapshot.project?.zones?.zones ?? snapshot.project?.zones ?? {}
  const zoneNames = Object.keys(zoneMap)
  const roleById = new Map()
  for (const role of [...(snapshot.global?.roles ?? []), ...(snapshot.roles ?? [])]) roleById.set(role.id, role)
  const projectRoleIds = new Set((snapshot.roles ?? []).map((role) => role.id))
  const globalRoles = snapshot.global?.roles ?? []
  const selectableRoles = initial?.mode === 'append'
    ? [...(snapshot.roles ?? []), ...globalRoles.filter((role) => !projectRoleIds.has(role.id))]
    : globalRoles
  const blueprints = snapshot.global?.blueprints ?? []
  const [tab, setTab] = useState(initial?.mode === 'append' ? 'roles' : initial?.mode === 'blueprint' ? 'blueprint' : initial?.mode === 'roles' ? 'roles' : 'manual')
  const [teamId, setTeamId] = useState(initial?.teamId ?? '')
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [blueprintId, setBlueprintId] = useState(initial?.blueprintId ?? blueprints[0]?.id ?? '')
  const [picks, setPicks] = useState([])
  const [roleRows, setRoleRows] = useState([])
  const [rolePicks, setRolePicks] = useState([])
  const [copyRoles, setCopyRoles] = useState(true)
  const [output, setOutput] = useState('')
  const [error, setError] = useState(null)
  const blueprint = blueprints.find((item) => item.id === blueprintId) ?? null
  const defaultZones = (roleId) => (roleById.get(roleId)?.writeZones ?? []).filter((zone) => zoneNames.includes(zone))
  const slotsOf = (item) => {
    const slots = []
    for (const slot of item?.roster ?? []) {
      for (let index = 0; index < (slot.count ?? 1); index += 1) {
        slots.push({ roleId: slot.roleId, zones: defaultZones(slot.roleId) })
      }
    }
    return slots
  }
  const expandRows = (rows) => {
    const out = []
    for (const row of rows) {
      for (let index = 0; index < row.count; index += 1) out.push({ roleId: row.roleId, zones: defaultZones(row.roleId) })
    }
    return out
  }
  const chooseBlueprint = (id) => {
    setBlueprintId(id)
    const item = blueprints.find((entry) => entry.id === id) ?? null
    setPicks(slotsOf(item))
    setName(item?.name || '')
    setGoal(item?.purpose || '')
    setTeamId(item ? 'team-' + item.id : '')
    setOutput('')
    setError(null)
  }
  const setZones = (list, setList, index, zone) => {
    setList(list.map((pick, at) => at === index ? { ...pick, zones: pick.zones.includes(zone) ? pick.zones.filter((item) => item !== zone) : [...pick.zones, zone] } : pick))
    setOutput('')
    setError(null)
  }
  const toggleRole = (roleId) => {
    const exists = roleRows.some((row) => row.roleId === roleId)
    const rows = exists ? roleRows.filter((row) => row.roleId !== roleId) : [...roleRows, { roleId, count: 1 }]
    setRoleRows(rows)
    setRolePicks(expandRows(rows))
    setOutput('')
    setError(null)
  }
  const setCount = (roleId, raw) => {
    const count = Math.max(1, Math.min(8, Math.floor(Number(raw) || 1)))
    const rows = roleRows.map((row) => (row.roleId === roleId ? { ...row, count } : row))
    setRoleRows(rows)
    setRolePicks(expandRows(rows))
    setOutput('')
    setError(null)
  }
  const generate = () => {
    if (tab === 'manual') {
      if (!name.trim()) return setError('先填团队名')
      if (!goal.trim()) return setError('先填目标——没有目标团队不知道自己为什么存在')
      const params = { name: name.trim(), goal: goal.trim() }
      if (teamId.trim()) params.teamId = teamId.trim()
      setError(null)
      setOutput('请调用 myteam_create_team，参数如下：\n' + JSON.stringify(params, null, 2))
      return
    }
    if (tab === 'blueprint') {
      if (!blueprint) return setError('先选一张蓝图（全局库还没有蓝图的话，去全局库新建）')
      const built = buildBlueprintInstructions({
        blueprint,
        zoneNames,
        roleById,
        teamId: teamId.trim() || 'team-' + blueprint.id,
        name: name.trim() || blueprint.name || blueprint.id,
        goal: goal.trim() || blueprint.purpose || '',
        picks,
      })
      if (built.error) return setError(built.error)
      setError(null)
      setOutput(built.text)
      return
    }
    if (roleRows.length === 0) return setError('先勾选至少一个角色')
    const append = initial?.mode === 'append'
    if (!append && !name.trim()) return setError('先填团队名')
    if (!append && !goal.trim()) return setError('先填目标——没有目标团队不知道自己为什么存在')
    const synthetic = { id: 'from-global-roles', roster: roleRows.map((row) => ({ roleId: row.roleId, count: row.count })) }
    const built = buildBlueprintInstructions({
      blueprint: synthetic,
      zoneNames,
      roleById,
      teamId: teamId.trim() || 'team-from-roles',
      name: name.trim(),
      goal: goal.trim(),
      picks: rolePicks,
      append,
    })
    if (built.error) return setError(built.error)
    const copies = copyRoles
      ? roleRows.filter((row) => !projectRoleIds.has(row.roleId)).map((row) => '/myteam_global_copy {"kind":"role","id":"' + row.roleId + '","to":"project"}')
      : []
    setError(null)
    setOutput((copies.length > 0 ? '先把全局角色复制到项目：\n' + copies.join('\n') + '\n\n' : '') + built.text)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output)
    } catch {
      /* 剪贴板不可用就让人手选 */
    }
  }
  return h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, initial?.mode === 'append' ? '追加成员到已有团队' : '新建团队'),
      h('span', { className: 'mt-muted-sm' }, initial?.mode === 'append' ? `teamId：${initial.teamId ?? '—'}；只生成 myteam_appoint 指令` : '面板只生成指令：发给队长后由对应的 myteam_* 工具执行'),
      h('span', { className: 'mt-grow' }),
      h('button', { type: 'button', className: 'mt-btn', onClick: onClose }, '收起'),
    ),
    initial?.mode === 'append'
      ? null
      : h(
          'div',
          { className: 'mt-actions', style: { marginTop: 8 } },
          h('button', { type: 'button', className: 'mt-btn' + (tab === 'manual' ? ' primary' : ''), onClick: () => setTab('manual') }, '手动新建'),
          h('button', { type: 'button', className: 'mt-btn' + (tab === 'blueprint' ? ' primary' : ''), onClick: () => setTab('blueprint') }, '从蓝图构建'),
          h(
            'button',
            { type: 'button', className: 'mt-btn' + (tab === 'roles' ? ' primary' : ''), onClick: () => setTab('roles') },
            initial?.mode === 'append' ? '选角色追加' : '从全局角色选配',
          ),
        ),
    tab === 'blueprint'
      ? h(
          'div',
          { style: { marginTop: 10 } },
          blueprints.length === 0
            ? h('div', { className: 'mt-muted-sm' }, '全局库还没有蓝图；去左侧栏 MyTeam → 蓝图新建一张，或先用手动新建。')
            : h(
                'div',
                { className: 'mt-kws' },
                blueprints.map((item) =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      className: 'mt-kw' + (item.id === blueprintId ? ' primary' : ''),
                      onClick: () => chooseBlueprint(item.id),
                    },
                    item.name || item.id,
                  ),
                ),
              ),
          blueprint
            ? h(
                'div',
                { style: { marginTop: 8 } },
                picks.map((pick, index) =>
                  h(
                    'div',
                    { key: index, style: { marginBottom: 8 } },
                    h('div', { className: 'mt-mono' }, (roleById.get(pick.roleId)?.name || pick.roleId) + ' · ' + pick.roleId),
                    zoneNames.length === 0
                      ? h('div', { className: 'mt-muted-sm' }, '项目没有 zone：先去设置页添加 zone，否则聘任无法切写集。')
                      : h(
                          'div',
                          { className: 'mt-kws' },
                          zoneNames.map((zone) =>
                            h(
                              'button',
                              {
                                key: zone,
                                type: 'button',
                                className: 'mt-kw' + (pick.zones.includes(zone) ? ' primary' : ''),
                                onClick: () => setZones(picks, setPicks, index, zone),
                              },
                              zone,
                            ),
                          ),
                        ),
                  ),
                ),
              )
            : null,
        )
      : null,
    tab === 'roles'
      ? h(
          'div',
          { style: { marginTop: 10 } },
          selectableRoles.length === 0
            ? h('div', { className: 'mt-muted-sm' }, '没有可用的角色。')
            : h(
                'div',
                { className: 'mt-kws', style: { flexDirection: 'column', alignItems: 'stretch', gap: 6 } },
                selectableRoles.map((role) => {
                  const chosen = roleRows.find((row) => row.roleId === role.id)
                  return h(
                    'label',
                    { key: role.id, className: 'mt-actions', style: { gap: 8, cursor: 'pointer' } },
                    h('input', { type: 'checkbox', checked: Boolean(chosen), onChange: () => toggleRole(role.id) }),
                    h('b', null, role.name || role.id),
                    h('span', { className: 'mt-tag mt-mono' }, role.id),
                    h('span', { className: 'mt-tag' }, projectRoleIds.has(role.id) ? '已在项目' : '仅全局'),
                    h('span', { className: 'mt-grow' }),
                    chosen
                      ? h('input', {
                          type: 'number',
                          min: 1,
                          max: 8,
                          value: chosen.count,
                          className: 'mt-input',
                          style: { width: 64 },
                          onChange: (event) => setCount(role.id, event.target.value),
                        })
                      : null,
                  )
                }),
              ),
          rolePicks.length > 0
            ? h(
                'div',
                { style: { marginTop: 8 } },
                rolePicks.map((pick, index) =>
                  h(
                    'div',
                    { key: index, style: { marginBottom: 8 } },
                    h('div', { className: 'mt-mono' }, (roleById.get(pick.roleId)?.name || pick.roleId) + ' · ' + pick.roleId),
                    zoneNames.length === 0
                      ? h('div', { className: 'mt-muted-sm' }, '项目没有 zone：先去设置页添加 zone，否则聘任无法切写集。')
                      : h(
                          'div',
                          { className: 'mt-kws' },
                          zoneNames.map((zone) =>
                            h(
                              'button',
                              {
                                key: zone,
                                type: 'button',
                                className: 'mt-kw' + (pick.zones.includes(zone) ? ' primary' : ''),
                                onClick: () => setZones(rolePicks, setRolePicks, index, zone),
                              },
                              zone,
                            ),
                          ),
                        ),
                  ),
                ),
                h(
                  'label',
                  { className: 'mt-actions', style: { gap: 8, marginTop: 4 } },
                  h('input', { type: 'checkbox', checked: copyRoles, onChange: () => setCopyRoles(!copyRoles) }),
                  h('span', { className: 'mt-muted-sm' }, '同时把「仅全局」的角色复制到项目（生成 /myteam_global_copy 指令）'),
                ),
              )
            : null,
        )
      : null,
    initial?.mode === 'append'
      ? h(
          'div',
          { className: 'mt-form', style: { marginTop: 10 } },
          h('div', { className: 'mt-mono' }, `目标团队：${initial.teamId ?? '—'}`),
          (() => {
            const roster = (snapshot.members ?? []).filter((member) => member.teamId === initial?.teamId && member.status !== 'released' && member.status !== 'archived')
            return h(
              'div',
              { className: 'mt-muted-sm', style: { marginTop: 4, lineHeight: 1.7 } },
              roster.length === 0
                ? '这个团队还没有在册成员。'
                : `在册 ${roster.length} 名：` + roster.map((member) => `${member.instanceName || member.roleId}（${(member.patterns ?? []).join(' / ') || '只读'}）`).join('；'),
              h('br'),
              '写集不能与在册成员重叠；同角色再聘一个时必须切 zoneSubset，否则 myteam_appoint 会拒。',
            )
          })(),
        )
      : h(
          'div',
          { className: 'mt-form', style: { marginTop: 10 } },
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '团队 id（可空）'), h('input', { className: 'mt-input', value: teamId, onChange: (event) => setTeamId(event.target.value), placeholder: '留空由宿主生成' })),
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '团队名'), h('input', { className: 'mt-input', value: name, onChange: (event) => setName(event.target.value) })),
          h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '目标（一句话）'), h('input', { className: 'mt-input', value: goal, onChange: (event) => setGoal(event.target.value) })),
        ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, error) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      output ? h('button', { type: 'button', className: 'mt-btn', onClick: copy }, '复制') : null,
    ),
    output ? h('pre', { className: 'mt-pre', style: { marginTop: 8, whiteSpace: 'pre-wrap' } }, output) : null,
  )
}

function renderTeam({ h, snapshot, onOpen, onGo, dissolve, onLoadAgentLog, useState, ui }) {
  const [tree, setTree] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [wizard, setWizard] = useState(null)
  const [appointingTeam, setAppointingTeam] = useState(null)
  const teams = snapshot.teams ?? []
  const members = snapshot.members ?? []
  const roles = snapshot.roles ?? []
  const blueprints = snapshot.global?.blueprints ?? []
  const activeCount = members.filter((member) => member.status === 'active').length
  const leftAll = members.filter((member) => member.status === 'released' || member.status === 'archived').length
  // 团队页是名册 + 历史：解散的照样列（标「已解散」），但数字要说清有几支已经没了
  const dissolvedCount = teams.filter((team) => team.status === 'dissolved').length
  const openWizard = (mode, extra) => {
    setWizard({ mode, ...(extra ?? {}) })
    setMenuOpen(false)
  }

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    dissolve?.error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, dissolve.error) : null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `${teams.length} 个团队`),
      dissolvedCount > 0 ? h('span', { className: 'mt-muted-sm', style: { marginLeft: -4 } }, `（${dissolvedCount} 支已解散）`) : null,
      h('i', { className: 'mt-sep' }),
      h('span', null, `${members.length} 名成员`),
      leftAll > 0 ? h('span', { className: 'mt-muted-sm', style: { marginLeft: -4 } }, `（${leftAll} 已离开）`) : null,
      h('i', { className: 'mt-sep' }),
      h('span', null, `${activeCount} 名可接活`),
      h('span', { className: 'mt-grow' }),
      h(
        'span',
        { className: 'mt-split' },
        h('button', { type: 'button', className: 'mt-btn', onClick: () => openWizard('manual') }, '新建团队'),
        h(
          'button',
          {
            type: 'button',
            className: 'mt-btn mt-split-caret',
            'aria-haspopup': 'menu',
            'aria-expanded': menuOpen,
            onClick: () => setMenuOpen(!menuOpen),
          },
          '▾',
        ),
        // 蓝图建队不再只藏在 ▾ 菜单里：菜单要两次点击，且之前复用实例会"点了没反应"。
        h(
          'button',
          {
            type: 'button',
            className: 'mt-btn',
            disabled: blueprints.length === 0,
            title: blueprints.length === 0 ? '全局库还没有蓝图：先在「定义 → 蓝图」或全局库建一张' : '按蓝图队形预填成员与写集',
            onClick: () => openWizard('blueprint'),
          },
          '从蓝图建队',
        ),
        menuOpen
          ? h(
              'div',
              { className: 'mt-menu', role: 'menu' },
              h(
                'button',
                { type: 'button', className: 'mt-menu-item', role: 'menuitem', onClick: () => openWizard('manual') },
                h('span', null, '手动新建'),
                h('small', null, '空表单，只建队'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-menu-item',
                  role: 'menuitem',
                  disabled: blueprints.length === 0,
                  onClick: () => openWizard('blueprint'),
                },
                h('span', null, '从蓝图构建…'),
                h('small', null, blueprints.length === 0 ? '全局库还没有蓝图' : '按蓝图队形预填成员与写集'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-menu-item',
                  role: 'menuitem',
                  onClick: () => openWizard('roles'),
                },
                h('span', null, '从全局角色选配…'),
                h('small', null, '多选全局角色 + 数量；可同时复制到项目'),
              ),
            )
          : null,
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setTree(!tree) }, tree ? '名册卡' : '名册树'),
    ),
    wizard
        ? h(TeamWizard, {
            // key 带上 mode：先点「新建团队」（manual）再点「从蓝图构建…」时，旧实现复用同一个实例，
            // useState 的初值不再生效，tab 停在 manual —— 看起来就是"点了没反应"。
            key: `wizard-${wizard.mode ?? 'manual'}-${wizard.teamId ?? ''}`,
            h,
            snapshot,
            initial: wizard,
            onClose: () => setWizard(null),
            useState,
          })
        : null,
    teams.length === 0
      ? h(
          'div',
          { className: 'mt-card', style: { marginTop: 10, padding: '14px 16px' } },
          h('h3', { className: 'mt-h2', style: { margin: '0 0 6px' } }, '还没有团队：先建一支'),
          h(
            'p',
            { className: 'mt-muted-sm', style: { margin: '0 0 10px', lineHeight: 1.8 } },
            '这个项目还没有团队。最省事的是挑一张全局蓝图（队形、写集、门禁都预填好），也可以手动建一支空队。',
          ),
          blueprints.length > 0
            ? h(
                'div',
                { className: 'mt-kws', style: { marginBottom: 10 } },
                blueprints.map((blueprint) =>
                  h(
                    'button',
                    {
                      key: blueprint.id,
                      type: 'button',
                      className: 'mt-btn',
                      title: `${blueprint.purpose ?? ''}${
                        (blueprint.roster ?? []).length > 0
                          ? ` · 队形 ${(blueprint.roster ?? []).map((slot) => `${slot.roleId}×${slot.count}`).join(' ')}`
                          : ''
                      }`,
                      onClick: () => openWizard('blueprint', { blueprintId: blueprint.id }),
                    },
                    `用蓝图「${blueprint.name || blueprint.id}」建队`,
                  ),
                ),
              )
            : h(
                'p',
                { className: 'mt-muted-sm', style: { margin: '0 0 10px' } },
                '全局库还没有蓝图：可以先手动建队，或者去定义页新建一张蓝图，再回来一键预填。',
                onGo
                  ? h(
                      'button',
                      { type: 'button', className: 'mt-btn', style: { marginLeft: 8 }, onClick: () => onGo('definitions') },
                      '去定义页新建蓝图',
                    )
                  : null,
              ),
          h(
            'div',
            { className: 'mt-actions' },
            h('button', { type: 'button', className: 'mt-btn primary', onClick: () => openWizard('manual') }, '手动建队'),
          ),
        )
      : null,
    appointingTeam
      ? h(ui.InstructionCard, {
          title: `聘成员到 ${appointingTeam}`,
          hint: `面板只生成指令：发给队长后由 myteam_appoint 聘任。角色的写集不能与在册成员重叠，必要时带 zoneSubset。本队目前在册 ${(snapshot.members ?? []).filter((member) => member.teamId === appointingTeam).length} 名，深度上限 2。`,
          choices: roles.map((role) => ({
            key: 'roleId',
            value: role.id,
            label: `${role.name || role.id}${role.hash ? ` · ${String(role.hash).slice(0, 8)}` : ''}`,
            detail: `写集 ${role.writeZones.join(' / ') || '未声明'} · 工具 ${role.allow.join(', ') || '未声明'}`,
          })),
          specs: [
            { key: 'roleId', label: '角色 id（点上面选，或直接填）', placeholder: '例如：code-front' },
            { key: 'zoneSubset', label: 'zone 子集（逗号分隔，可空）', placeholder: 'frontend' },
            { key: 'instanceName', label: '实例名（可空）', placeholder: '例如：结算页前端' },
            { key: 'memberId', label: '预分配 memberId（可空）', placeholder: 'member-2-xxxx' },
          ],
          makeParams: (values) => {
            const roleId = values.roleId.trim()
            if (!roleId) return { error: '先填角色 id' }
            /** @type {Record<string, unknown>} */
            const params = { teamId: appointingTeam, roleId }
            const zones = values.zoneSubset
              .split(',')
              .map((item) => item.trim())
              .filter((item) => item !== '')
            if (zones.length > 0) params.zoneSubset = zones
            if (values.instanceName.trim()) params.instanceName = values.instanceName.trim()
            if (values.memberId.trim()) params.memberId = values.memberId.trim()
            return { tool: 'myteam_appoint', params }
          },
          onClose: () => setAppointingTeam(null),
        })
      : null,
    tree
      ? RosterTree({ h, snapshot, teams, onOpen })
      : teams.map((team) => {
          const roster = members.filter((member) => member.teamId === team.id)
          const active = roster.filter((member) => member.status === 'active').length
          const live = roster.filter((member) => member.status === 'active' || member.status === 'paused')
          const left = roster.filter((member) => member.status === 'released' || member.status === 'archived')
          return h(
            'section',
            { key: team.id, className: 'mt-team' },
            h(
              'div',
              { className: 'mt-team-h' },
              h('span', { className: 'mt-dot run' }),
              h('b', null, team.name || team.id),
              h('span', { className: 'mt-tag' }, STATUS_ZH[team.status] ?? team.status ?? '—'),
              team.status !== 'dissolved'
                ? [
                    h('button', { key: 'appoint', type: 'button', className: 'mt-btn', onClick: () => setAppointingTeam(team.id) }, '聘成员'),
                    h('button', { key: 'batch', type: 'button', className: 'mt-btn', onClick: () => setWizard({ mode: 'append', teamId: team.id }) }, '批量追加'),
                  ]
                : null,
              dissolve && team.status !== 'dissolved'
                ? dissolve.confirmingId === team.id
                  ? [
                      h(
                        'button',
                        { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: dissolve.busy, onClick: () => dissolve.onConfirm(team.id) },
                        dissolve.busy ? '解散中…' : '确认解散',
                      ),
                      h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: dissolve.onCancel }, '取消'),
                    ]
                  : h('button', { key: 'ask', type: 'button', className: 'mt-btn', onClick: () => dissolve.onAsk(team.id) }, '解散')
                : null,
              h('span', { className: 'mt-team-n' }, `${live.length} 名在册${left.length > 0 ? ` · ${left.length} 名已离开` : ''}`),
            ),
            h(
              'div',
              { className: 'mt-team-meta' },
              h('span', { className: 'mt-k' }, '队长'),
              h(
                'span',
                { className: 'mt-v' },
                `会话 ${shortId(team.captain?.sessionId)} · gen ${team.captain?.generation ?? '—'} · ${
                  STATUS_ZH[team.captain?.status] ?? team.captain?.status ?? '未知'
                }`,
              ),
              h('span', { className: 'mt-k' }, '成员'),
              h('span', { className: 'mt-v' }, `${live.length} 名在册 · ${active} 名可接活${left.length > 0 ? ` · ${left.length} 名已离开` : ''}`),
              h('span', { className: 'mt-k' }, '目标'),
              h('span', { className: 'mt-v', title: team.goal || '' }, team.goal || '（没有目标）'),
            ),
            roster.length === 0
              ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '这个团队还没有成员。让队长聘任（myteam_appoint）。')
              : h(
                  'div',
                  null,
                  live.length === 0
                    ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '没有在册成员（都已离开）。')
                    : h(
                        'div',
                        { className: 'mt-cards mt-team-roster' },
                        live.map((member) => h(MemberCard, { key: member.id, member, onOpen, ui, h })),
                      ),
                  left.length > 0
                    ? h(
                        'div',
                        { className: 'mt-left-group' },
                        h(
                          'div',
                          { className: 'mt-layer' },
                          h('b', null, '已离开'),
                          h('span', null, `${left.length} 名`),
                          h('i'),
                        ),
                        h(
                          'div',
                          { className: 'mt-cards mt-team-roster' },
                          left.map((member) => h(MemberCard, { key: member.id, member, onOpen, ui, h })),
                        ),
                      )
                    : null,
                ),
          )
        }),
    Subagents({
      h,
      items: snapshot.subagents ?? [],
      onLoadLog: onLoadAgentLog ?? (async () => ({ error: '面板没有接上读取通道' })),
      useState,
    }),
  )
}

function renderMemberDetail({ h, member, teamName, onBack, onLoadLog, stop, useState }) {
  const role = member.role
  const list = (items) => (items.length === 0 ? '未声明' : items.join('、'))
  const name = member.instanceName || member.roleId
  const [log, setLog] = useState(null)
  const [logBusy, setLogBusy] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const openLog = async () => {
    setLogOpen(true)
    if (log !== null || typeof onLoadLog !== 'function' || !member.sessionId) return
    setLogBusy(true)
    try {
      setLog(await onLoadLog(member.sessionId))
    } finally {
      setLogBusy(false)
    }
  }
  const kv = (label, value) =>
    [h('span', { key: `${label}-k`, className: 'mt-k' }, label), h('span', { key: `${label}-v`, className: 'mt-v', title: String(value) }, value)]

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 6 } },
      h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回名册'),
      h('span', { className: 'mt-grow' }),
      member.sessionId
        ? h('button', { type: 'button', className: 'mt-btn', onClick: openLog }, logOpen ? '收起记录' : '看子代理记录')
        : h('span', { className: 'mt-muted-sm' }, '没有会话（未 spawn）'),
    ),
    logOpen
      ? h(
          'div',
          { className: 'mt-team', style: { marginTop: 8 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '子代理会话记录'),
            h('span', { className: 'mt-tag mt-mono' }, member.sessionId ?? ''),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-muted-sm' }, '只读；最近 40 条事件'),
          ),
          logBusy
            ? h('p', { className: 'mt-muted-sm' }, '正在读…')
            : log && log.error
              ? h('p', { className: 'mt-muted-sm' }, `读不到：${log.error}`)
              : log && log.lines && log.lines.length > 0
                ? h(
                    'pre',
                    { className: 'mt-pre', style: { maxHeight: 360, overflow: 'auto', whiteSpace: 'pre-wrap' } },
                    log.lines.join('\n'),
                  )
                : h('p', { className: 'mt-muted-sm' }, log?.text ?? '没有记录'),
        )
      : null,
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          h('span', { className: 'mt-av', style: { marginRight: 8 } }, name.slice(0, 1)),
          name,
          h('span', { className: 'mt-tag' }, `d${member.depth}`),
          h('span', { className: 'mt-tag' }, STATUS_ZH[member.status] ?? member.status),
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, member.id),
          h('i', { className: 'mt-sep' }),
          h('span', null, teamName ?? member.teamId),
          h('i', { className: 'mt-sep' }),
          h('span', null, `角色 ${role?.name ?? member.roleId}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `gen ${member.generation ?? '—'}`),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-chipbar' },
      h('span', { className: 'mt-chip' }, `深度 ${member.depth}`),
      h('span', { className: 'mt-chip' }, `${member.children} 个子成员`),
      h('span', { className: 'mt-chip' }, member.hasSession ? '会话已绑定' : '会话未绑定'),
      h('span', { className: 'mt-chip mt-mono' }, member.roleHash ? `hash ${String(member.roleHash).slice(0, 12)}` : 'hash 未读到'),
    ),
    member.status === 'paused'
      ? h('div', { className: 'mt-banner plan', style: { margin: '10px 0 0' } },
          h('span', { className: 'mt-banner-ic' }, '!'),
          h('div', null, h('b', null, '这个成员已暂停'), h('span', null, '新活不会再派给它；恢复要队长调用 myteam_resume。')),
        )
      : null,
    h('div', { className: 'mt-layer' }, h('b', null, '在做的事'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      member.doing
        ? h(
            'div',
            { className: 'mt-line' },
            h('span', { className: 'mt-line-tx', style: { whiteSpace: 'normal' } }, `${member.doing.id} · ${member.doing.title}`),
            h('span', { className: 'mt-line-meta' }, STATUS_ZH[member.doing.status] ?? member.doing.status ?? ''),
          )
        : h('span', { className: 'mt-muted-sm' }, '空闲（没有进行中的任务）'),
    ),
    stop?.error ? h('div', { className: 'mt-action-err', style: { marginTop: 10 } }, stop.error) : null,
    stop?.notice
      ? h('div', { className: 'mt-banner plan', style: { margin: '10px 0 0' } },
          h('span', { className: 'mt-banner-ic' }, '✓'),
          h('div', null, h('b', null, '已发出停止'), h('span', null, stop.notice)),
        )
      : null,
    member.doing
      ? h(
          'div',
          { className: 'mt-actions', style: { marginTop: 10 } },
          stop?.confirmingId === member.id
            ? [
                h('button', { key: 'yes', type: 'button', className: 'mt-btn primary', disabled: stop?.busy, onClick: () => stop?.onConfirm(member.id) }, stop?.busy ? '停止中…' : '确认停止'),
                h('button', { key: 'no', type: 'button', className: 'mt-btn', onClick: () => stop?.onCancel() }, '取消'),
              ]
            : h('button', { type: 'button', className: 'mt-btn', disabled: stop?.busy, onClick: () => stop?.onAsk(member.id) }, '停止这个成员'),
          h('span', { className: 'mt-note' }, '只停当前回合：任务仍在进行中，收口要 revoke 或让队长裁决。'),
        )
      : h('div', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '空闲成员没有可停的回合。'),
    h('div', { className: 'mt-layer' }, h('b', null, '角色定义'), h('span', null, '聘任快照'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      h(
        'div',
        { className: 'mt-team-meta' },
        kv('职责', role?.purpose || '（角色定义未读到）'),
        kv('工具 allow', list(role?.allow ?? [])),
        kv('工具 deny', list(role?.deny ?? [])),
        kv('Skill', list(role?.skills ?? [])),
      ),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '写集'), h('span', null, member.patterns.length === 0 ? '只读' : `${member.patterns.length} 条`), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      member.patterns.length === 0
        ? h('span', { className: 'mt-muted-sm' }, '写集为空：这个成员只能读。')
        : h(
            'div',
            { className: 'mt-kws' },
            member.patterns.map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          ),
    ),
    h(
      'div',
      { className: 'mt-layer' },
      h('b', null, '读集'),
      h('span', null, member.readSet?.wildcard === false ? `${(member.readSet?.patterns ?? []).length} 条` : '不限'),
      h('i'),
    ),
    h(
      'div',
      { className: 'mt-card' },
      member.readSet?.wildcard === false
        ? h(
            'div',
            { className: 'mt-kws' },
            (member.readSet?.patterns ?? []).map((pattern) => h('span', { key: pattern, className: 'mt-kw mt-mono' }, pattern)),
          )
        : h('span', { className: 'mt-muted-sm' }, '聘任时没有指定读边界：这个成员可以读整个项目。'),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '记录'), h('i')),
    h(
      'div',
      { className: 'mt-card' },
      h(
        'div',
        { className: 'mt-team-meta' },
        kv('roleHash', member.roleHash ?? '—'),
        kv('违规计数', `${member.violations}（提示；判据是完成时的事后核）`),
        kv('世代 / 深度', `gen ${member.generation ?? '—'} · d${member.depth}`),
      ),
    ),
  )
}

  // ---- client/views/knowledge.js ----

/**
 * 知识页：按状态分组的卡片列表 + 详情（提案人 / 采纳人 / 证据 / 来源任务 / 正文）。
 */


function KnowledgeCard({ h, entry, onOpen }) {
  return h(
    'button',
    {
      type: 'button',
      className: 'mt-card mt-kcard',
      onClick: () => onOpen(entry.id),
      style: { textAlign: 'left', width: '100%' },
    },
    h(
      'div',
      { className: 'mt-khead' },
      h('span', { className: 'mt-nm', title: entry.title }, entry.title),
      h('span', { className: 'mt-tag' }, KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      h('span', { className: 'mt-mono', style: { opacity: 0.65 } }, `rev ${entry.revision ?? '—'}`),
    ),
    h('p', { className: 'mt-purpose', title: entry.body }, entry.body || '（没有正文）'),
    h(
      'div',
      { className: 'mt-kws' },
      h('span', { className: 'mt-kw' }, `证据 ${(entry.evidenceIds ?? []).length}`),
      h('span', { className: 'mt-kw' }, `来源任务 ${(entry.sourceTaskIds ?? []).length}`),
      entry.supersededBy ? h('span', { className: 'mt-kw' }, `→ ${entry.supersededBy}`) : null,
    ),
  )
}

function renderKnowledge({ h, snapshot, onOpen, ui }) {
  const entries = snapshot.knowledge ?? []
  const groups = [
    ['proposed', '待采纳'],
    ['adopted', '已采纳'],
    ['rejected', '已拒绝'],
    ['superseded', '已被取代'],
  ]
  const shown = groups
    .map(([status, label]) => [status, label, entries.filter((entry) => entry.status === status)])
    .filter(([, , list]) => list.length > 0)

  const proposed = entries.filter((entry) => entry.status === 'proposed').length
  const adopted = entries.filter((entry) => entry.status === 'adopted').length

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    entries.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有知识。成员或队长可以用 myteam_knowledge_propose 提案。')
      : h(
          'div',
          null,
          h(
            'p',
            { className: 'mt-mem-sub' },
            h('span', null, `${entries.length} 条知识`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${proposed} 条待采纳`),
            h('i', { className: 'mt-sep' }),
            h('span', null, `${adopted} 条已采纳`),
          ),
          proposed > 0
            ? h(
                'div',
                { className: 'mt-banner plan' },
                h('span', { className: 'mt-banner-ic' }, '!'),
                h(
                  'div',
                  null,
                  h('b', null, `${proposed} 条知识提案待确认`),
                  h('span', null, '采纳后才进入已采纳条目；采纳需要至少一条证据。'),
                ),
              )
            : null,
          shown.map(([status, label, list]) =>
            h(
              'div',
              { key: status },
              h(
                'div',
                { className: 'mt-layer' },
                h('b', null, label),
                h('span', null, `${list.length} 条`),
                h('i'),
              ),
              h(
                'div',
                { className: 'mt-grid mt-c2' },
                list.map((entry) => h(KnowledgeCard, { key: entry.id, entry, onOpen, h })),
              ),
            ),
          ),
        ),
  )
}

function renderKnowledgeDetail({ h, entry, onBack, onOpenTask }) {
  const row = (label, value) =>
    [h('dt', { key: `${label}-k` }, label), h('dd', { key: `${label}-v` }, value)]
  const who = (actor) => {
    if (!actor) return '—'
    if (actor.kind === 'member') return `成员 ${actor.memberId ?? '—'}`
    if (actor.kind === 'captain') return `队长 ${actor.teamId ?? '—'}`
    if (actor.kind === 'human') return `人类 ${actor.userId ?? '—'}`
    return String(actor.kind ?? '—')
  }
  const ids = (list) => (list.length === 0 ? '（无）' : h('span', null, list.map((id) => h('span', { key: id, className: 'mt-kw mt-mono', style: { marginRight: 4 } }, id))))
  // 来源任务要能点进去：知识是"从哪条任务学到的"，光给 id 等于让人自己去翻
  const taskIds = (list) =>
    (list ?? []).length === 0
      ? '（无）'
      : h(
          'span',
          null,
          (list ?? []).map((id) =>
            typeof onOpenTask === 'function'
              ? h(
                  'button',
                  { key: id, type: 'button', className: 'mt-kw mt-mono', style: { marginRight: 4, cursor: 'pointer' }, onClick: () => onOpenTask(id) },
                  id,
                )
              : h('span', { key: id, className: 'mt-kw mt-mono', style: { marginRight: 4 } }, id),
          ),
        )
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回知识'),
    h(
      'div',
      { className: 'mt-khead', style: { marginBottom: 10 } },
      h('span', { className: 'mt-nm mt-kdetail', style: { fontSize: 15 } }, entry.title),
      h('span', { className: 'mt-tag' }, KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-mono', style: { opacity: 0.7 } }, `rev ${entry.revision ?? '—'}`),
    ),
    h(
      'dl',
      { className: 'mt-dl' },
      row('状态', KNOWLEDGE_STATUS_ZH[entry.status] ?? entry.status),
      row('证据', ids(entry.evidenceIds ?? [])),
      row('来源任务', taskIds(entry.sourceTaskIds ?? [])),
      row('提案人', who(entry.proposedBy)),
      row('采纳人', who(entry.adoptedBy)),
      row('被谁取代', entry.supersededBy ?? '—'),
      row('创建 / 更新', `${timeOf(entry.createdAt)} / ${timeOf(entry.updatedAt)}`),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '正文'), h('i')),
    h(
      'div',
      { className: 'mt-card', style: { whiteSpace: 'pre-wrap', lineHeight: 1.65 } },
      entry.body || '（没有正文）',
    ),
  )
}

  // ---- client/views/memory.js ----

/**
 * 记忆页：长期记忆库列表与最近条目。
 *
 * 记忆不在事件流里（独立存储）；读不到时写明原因，不显示成"没有记忆"。
 */


function renderMemory({ h, snapshot, ui }) {
  const memory = snapshot.memory
  if (!memory) return h('div', { className: 'mt-empty' }, '记忆存储没有打开，面板读不到记忆。')
  if (memory.error) return h('div', { className: 'mt-empty' }, `记忆读不到：${memory.error}`)

  const banks = memory.banks ?? []
  const entries = memory.entries ?? []
  const teamCount = banks.filter((bank) => bank.scope === 'team').length
  const byBank = new Map(banks.map((bank) => [bank.id, entries.filter((entry) => entry.bankId === bank.id)]))

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h('h2', { className: 'mt-h2' }, '长期记忆', h('span', { className: 'mt-h2-tag' }, '团队视图 · Memory')),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', null, `${banks.length} 个 bank`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `团队 ${teamCount} · 成员 ${banks.length - teamCount}`),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${entries.length} 条`),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-banner info' },
      h('span', { className: 'mt-banner-ic' }, 'i'),
      h('div', null, h('b', null, '记忆不属于知识'), h('span', null, '记忆在独立存储里，事件流不复制正文；会话释放不会丢，成员也不能凭 entry id 删别人的 bank。')),
    ),
    banks.length === 0
      ? h('div', { className: 'mt-empty' }, '还没有记忆库。队长可以用 myteam_memory_open 开一个；完成任务时带 lesson 会自动写入。')
      : banks.map((bank) => {
          const list = byBank.get(bank.id) ?? []
          return h(
            'section',
            { key: bank.id, className: 'mt-bank' },
            h(
              'div',
              { className: 'mt-bank-h' },
              h('span', { className: 'mt-dot run' }),
              h('b', null, bank.title || (bank.scope === 'team' ? `团队 · ${bank.teamId}` : `成员 · ${bank.ownerId}`)),
              bank.archivedAt ? h('span', { className: 'mt-tag' }, '已归档') : null,
              h('span', { className: 'mt-bank-n' }, `${list.length} 条`),
            ),
            list.slice(0, 5).map((entry) =>
              h(
                'div',
                { key: entry.id, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, entry.body),
                h(
                  'span',
                  { className: 'mt-line-meta' },
                  `${entry.actorKind === 'member' ? '成员' : '队长'} · ${timeOf(entry.createdAt)}`,
                ),
              ),
            ),
            h(
              'div',
              { className: 'mt-bank-f' },
              bank.archivedAt
                ? '已归档：仍可读，不再接受新记忆'
                : bank.writers?.length
                  ? `可写：${bank.writers.join('、')}`
                  : '只有队长可写',
            ),
          )
        }),
  )
}

  // ---- client/views/definitions.js ----

/**
 * 定义页：项目角色列表 / 角色详情 / 全局库三个页签（角色、蓝图、工作流）。
 *
 * 全局库是文件，不是事件域（D18）；编辑 / 下架 / 复制都只发人类命令或动作回调。
 */

function definitionActions(h, kind, id, props) {
  const builtin = props?.builtin === true
  // 全局页**不提供「复制到项目」**：它没有"当前项目"上下文，点了也不知道复制到哪。
  // 从全局到项目的复制只从项目侧发起（定义页「从全局库引入角色」/ 建队向导）。
  if (builtin) return []
  return [
    h(
      'button',
      {
        key: 'archive',
        type: 'button',
        className: 'mt-btn',
        onClick: () => props.onGlobalAction('archive', { kind, id }),
      },
      '下架',
    ),
  ]
}

function renderRoleDetail({ h, role, members, onBack }) {
  const using = (members ?? []).filter((member) => member.roleId === role.id)
  const chip = (key, value) => h('span', { key, className: 'mt-chip' }, value)
  return h(
    'div',
    null,
    h('button', { type: 'button', className: 'mt-back', onClick: onBack }, '‹ 返回定义'),
    h(
      'div',
      { className: 'mt-mem-hd' },
      h(
        'div',
        null,
        h(
          'h2',
          { className: 'mt-h2' },
          role.name || role.id,
          h('span', { className: 'mt-tag mt-mono' }, role.id),
          h('span', { className: 'mt-tag' }, role.scope || '未声明'),
        ),
        h(
          'p',
          { className: 'mt-mem-sub' },
          h('span', { className: 'mt-mono' }, role.hash ? `hash ${role.hash}` : 'hash 未读到'),
          h('i', { className: 'mt-sep' }),
          h('span', null, `${using.length} 名在岗成员`),
        ),
      ),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '职责'), h('i')),
    h('div', { className: 'mt-card' }, role.purpose || '未声明'),
    h('div', { className: 'mt-layer' }, h('b', null, '人设全文'), h('span', null, '注入在 runtime-context'), h('i')),
    role.instructions
      ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, role.instructions)
      : h('div', { className: 'mt-empty' }, '角色没有写 instructions。聘任时就不会注入人设。'),
    h('div', { className: 'mt-layer' }, h('b', null, '工具面'), h('i')),
    h(
      'div',
      { className: 'mt-chipbar' },
      role.allow.length === 0 ? chip('none-allow', 'allow 未声明') : role.allow.map((tool) => chip(`a-${tool}`, tool)),
      h('span', { className: 'mt-grow' }),
      role.deny.length === 0 ? chip('none-deny', 'deny 未声明') : role.deny.map((tool) => chip(`d-${tool}`, tool)),
    ),
    h('div', { className: 'mt-layer' }, h('b', null, '写集 / 读集'), h('i')),
    h(
      'div',
      { className: 'mt-chipbar' },
      role.writeZones.length === 0 ? chip('none-w', '写集未声明') : role.writeZones.map((zone) => chip(`w-${zone}`, `写 ${zone}`)),
      role.readZones === '*'
        ? chip('read-all', '读 全部')
        : (role.readZones ?? []).length === 0
          ? chip('none-r', '读集未声明')
          : (role.readZones ?? []).map((zone) => chip(`r-${zone}`, `读 ${zone}`)),
    ),
    (role.skills ?? []).length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, 'Skill'), h('i')),
          h('div', { className: 'mt-chipbar' }, role.skills.map((skill) => chip(`s-${skill}`, skill))),
        )
      : null,
    (role.history ?? []).length > 0
      ? h(
          'div',
          null,
          h('div', { className: 'mt-layer' }, h('b', null, '最近改动'), h('span', null, `${role.history.length} 条`), h('i')),
          h(
            'div',
            { className: 'mt-card' },
            role.history.map((item, position) =>
              h(
                'div',
                { key: position, className: 'mt-line' },
                h('span', { className: 'mt-line-tx' }, `r${item.revision ?? '—'} · ${item.summary ?? '（无说明）'}`),
                h('span', { className: 'mt-line-meta' }, item.hash ? String(item.hash).slice(0, 10) : '—'),
              ),
            ),
          ),
        )
      : null,
  )
}

function renderDefinitions({ h, snapshot, ui, useState, onGlobalAction, actionMessage }) {
  const [openRoleId, setOpenRoleId] = useState(null)
  const [pickingGlobal, setPickingGlobal] = useState(false)
  const project = snapshot.project
  const roles = snapshot.roles ?? []
  const zones = project?.zones?.zones ?? null
  const globalRoles = snapshot.global?.roles ?? []
  const projectRoleIds = new Set(roles.map((role) => role.id))
  const importable = globalRoles.filter((role) => !projectRoleIds.has(role.id))
  const openRole = roles.find((role) => role.id === openRoleId) ?? null
  if (openRole) {
    return renderRoleDetail({ h, role: openRole, members: snapshot.members ?? [], onBack: () => setOpenRoleId(null) })
  }
  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 8 } },
      h('span', { className: 'mt-tag' }, '范围：当前项目'),
      h('span', { className: 'mt-muted-sm mt-mono' }, project?.root ?? '（没有工作目录）'),
      h('span', { className: 'mt-grow' }),
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn',
          onClick: () => setPickingGlobal(!pickingGlobal),
          disabled: globalRoles.length === 0,
          title: globalRoles.length === 0 ? '全局库还没有角色' : '从全局角色库复制一个角色到本项目的 roles/ 目录',
        },
        pickingGlobal ? '收起引入' : '从全局库引入角色',
      ),
    ),
    pickingGlobal
      ? h(
          'section',
          { className: 'mt-team', style: { marginBottom: 10 } },
          h(
            'div',
            { className: 'mt-team-h' },
            h('b', null, '从全局库引入角色'),
            h('span', { className: 'mt-muted-sm' }, '复制到本项目后可以在项目里编辑，不影响全局原件'),
            h('span', { className: 'mt-grow' }),
            h('span', { className: 'mt-tag' }, `${importable.length} 个可引入`),
          ),
          importable.length === 0
            ? h('div', { className: 'mt-empty', style: { marginTop: 8 } }, '全局角色都已经在项目里了。')
            : h(
                'div',
                { style: { marginTop: 8 } },
                importable.map((role) =>
                  h(
                    'div',
                    { key: role.id, className: 'mt-actions', style: { marginBottom: 6 } },
                    h('b', null, role.name || role.id),
                    h('span', { className: 'mt-tag mt-mono' }, role.id),
                    h('span', { className: 'mt-muted-sm' }, `写集 ${(role.writeZones ?? []).join(' / ') || '未声明'}`),
                    h('span', { className: 'mt-grow' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'mt-btn primary',
                        disabled: !onGlobalAction,
                        onClick: () => onGlobalAction?.('copy', { kind: 'role', id: role.id, to: 'project' }),
                      },
                      '引入',
                    ),
                  ),
                ),
              ),
          actionMessage ? h('div', { className: 'mt-pre', style: { marginTop: 8 } }, actionMessage) : null,
        )
      : null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, project?.initialized ? 'project.json 已读到' : '项目未初始化'),
      h('i', { className: 'mt-sep' }),
      h('span', null, `${roles.length} 个角色定义`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '定义落文件、运行态落事件（D18）：这里读的全是文件，不是投影'),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, project?.name || project?.projectId || '项目'),
        h('span', { className: 'mt-tag mt-mono' }, project?.initialized ? project.projectId ?? '—' : '未初始化'),
      ),
      zones
        ? h(
            'div',
            { className: 'mt-team-meta' },
            h('span', { className: 'mt-k' }, 'zone'),
            h(
              'span',
              { className: 'mt-v' },
              `${Object.keys(zones).length} 个：${Object.keys(zones).join(' / ')}`,
            ),
            Object.entries(zones).map(([zone, globs]) =>
              h(
                'div',
                { key: zone, className: 'mt-def-zone' },
                h('span', { className: 'mt-tag' }, zone),
                h('span', { className: 'mt-mono mt-muted-sm' }, (globs ?? []).join('  ')),
              ),
            ),
          )
        : h('div', { className: 'mt-empty', style: { marginTop: 10 } }, project?.reason ?? '没有读到 project.json 的 zones'),
    ),
    roles.length === 0
      ? h('div', { className: 'mt-empty', style: { marginTop: 12 } }, 'roles/ 目录里还没有角色定义。')
      : h(
          'div',
          { className: 'mt-role-cards' },
          roles.map((role) => {
            const onDuty = (snapshot.members ?? []).filter((member) => member.roleId === role.id && member.status === 'active').length
            return h(
              'section',
              {
                key: role.id,
                className: 'mt-role-card clickable',
                onClick: () => setOpenRoleId(role.id),
                title: role.purpose || role.id,
              },
              h(
                'div',
                { className: 'mt-role-card-h' },
                h('span', { className: 'mt-dot run' }),
                h('b', null, role.name || role.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag mt-mono' }, role.id),
              ),
              h('p', { className: 'mt-role-purpose' }, role.purpose || '未声明职责'),
              h(
                'div',
                { className: 'mt-role-chips' },
                role.allow.length === 0
                  ? h('span', { className: 'mt-tag' }, '只读')
                  : h('span', { className: 'mt-tag mt-mono' }, `工具 ${role.allow.length}`),
                role.boundaryDeferred
                  ? h('span', { className: 'mt-tag' }, '边界待定')
                  : h('span', { className: 'mt-tag mt-mono' }, role.writeZones.length === 0 ? '只读' : `写集 ${role.writeZones.length}`),
                h('span', { className: 'mt-tag' }, onDuty > 0 ? `在岗 ${onDuty}` : '无人在岗'),
                h('span', { className: 'mt-tag' }, role.scope || '未声明'),
              ),
              h(
                'div',
                { className: 'mt-role-foot' },
                h('span', { className: 'mt-mono', title: role.hash ?? '' }, role.hash ? `${String(role.hash).slice(0, 13)}…` : 'hash 未读到'),
                h('span', { className: 'mt-grow' }),
                h('span', null, '查看 ›'),
              ),
            )
          }),
        ),
  )
}

function GlobalRoles({ h, snapshot, onUpdate, message, busy, onGlobalAction, actionMessage, useState, ui }) {
  const global = snapshot.global
  const roles = global?.roles ?? []
  const [copied, setCopied] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState({ name: '', purpose: '', instructions: '', tools: '', zones: '', summary: '' })
  const sample = `/myteam_role_publish ${JSON.stringify({ roleId: (snapshot.roles ?? [])[0]?.id ?? 'code-front' })}`

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, `${roles.length} 个全局角色`),
      h('i', { className: 'mt-sep' }),
      h('span', { className: 'mt-muted-sm mt-mono' }, global?.root ?? '（没有全局库路径）'),
    ),
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.error
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到全局库：${global.error}`)
      : null,
    roles.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '还没有全局角色'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '全局库是文件，不是事件域：发布 = 把这个项目里的一个角色定义复制到全局目录（scope=global，version=1）。',
            h('br'),
            '同 id 且内容相同的重复发布不会重写文件；同 id 内容不同会被拒绝——全局角色会被别的项目引用，静默覆盖等于改别人的角色。',
          ),
          h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, sample),
          h(
            'div',
            { className: 'mt-actions', style: { marginTop: 8 } },
            h(
              'button',
              {
                type: 'button',
                className: 'mt-btn',
                onClick: async () => {
                  try {
                    await navigator.clipboard.writeText(sample)
                    setCopied(true)
                  } catch {
                    setCopied(false)
                  }
                },
              },
              copied ? '已复制' : '复制发布指令',
            ),
          ),
        )
      : h(
          'div',
          { className: 'mt-role-cards', style: { marginTop: 12 } },
          roles.map((role) =>
            h(
              'section',
              {
                key: role.id,
                className: 'mt-role-card',
                style: editingId === role.id ? { gridColumn: '1 / -1' } : null,
              },
              h(
                'div',
                { className: 'mt-role-card-h' },
                h('b', null, role.name || role.id),
                h('span', { className: 'mt-tag mt-mono' }, role.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, role.scope ?? 'global'),
                role.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                role.builtin
                  ? null
                  : h(
                      'button',
                      {
                        type: 'button',
                        className: 'mt-btn',
                        onClick: () => {
                          setEditingId(editingId === role.id ? null : role.id)
                          setForm({
                            name: role.name ?? '',
                            purpose: role.purpose ?? '',
                            instructions: role.instructions ?? '',
                            tools: role.allow.join(', '),
                            zones: role.writeZones.join(', '),
                            summary: '',
                          })
                        },
                      },
                      editingId === role.id ? '收起' : '编辑',
                    ),
              ),
              h('p', { className: 'mt-role-purpose' }, role.purpose ?? '（没有写职责）'),
              h(
                'div',
                { className: 'mt-role-chips' },
                role.allow.length === 0
                  ? h('span', { className: 'mt-tag' }, '只读')
                  : h('span', { className: 'mt-tag mt-mono' }, '工具 ' + role.allow.length),
                h('span', { className: 'mt-tag mt-mono' }, role.writeZones.length === 0 ? '写集 0' : '写集 ' + role.writeZones.length),
              ),
              h(
                'div',
                { className: 'mt-role-foot' },
                h('span', { className: 'mt-mono', title: role.hash ?? '' }, role.hash ? String(role.hash).slice(0, 13) + '…' : 'hash 未读到'),
                h('span', { className: 'mt-grow' }),
                ...definitionActions(h, 'role', role.id, { builtin: role.builtin, onGlobalAction: (command, payload) => onGlobalAction && onGlobalAction(command, payload) }),
              ),
              editingId === role.id
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'mt-form', style: { marginTop: 8 } },
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '名字'),
                        h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '职责（一句话）'),
                        h('input', { className: 'mt-input', value: form.purpose, onChange: (event) => setForm({ ...form, purpose: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '工具（逗号分隔）'),
                        h('input', { className: 'mt-input', value: form.tools, onChange: (event) => setForm({ ...form, tools: event.target.value }) }),
                      ),
                      h(
                        'label',
                        { className: 'mt-field' },
                        h('span', { className: 'mt-field-k' }, '写集 zone（逗号分隔，可空 = 只读）'),
                        h('input', { className: 'mt-input', value: form.zones, onChange: (event) => setForm({ ...form, zones: event.target.value }) }),
                      ),
                    ),
                    h(
                      'label',
                      { className: 'mt-field', style: { marginTop: 8 } },
                      h('span', { className: 'mt-field-k' }, '人设 instructions（留空则不改）'),
                      h('textarea', { className: 'mt-input', rows: 3, value: form.instructions, onChange: (event) => setForm({ ...form, instructions: event.target.value }) }),
                    ),
                    h(
                      'label',
                      { className: 'mt-field', style: { marginTop: 8 } },
                      h('span', { className: 'mt-field-k' }, '改动摘要（必填，进历史）'),
                      h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) }),
                    ),
                    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
                    h(
                      'div',
                      { className: 'mt-actions', style: { marginTop: 8 } },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mt-btn primary',
                          disabled: busy,
                          onClick: () => {
                            const patch = {
                              profile: { name: form.name.trim(), purpose: form.purpose.trim() },
                              capability: {
                                toolPolicy: {
                                  allow: form.tools.split(',').map((item) => item.trim()).filter(Boolean),
                                },
                                writeZones: form.zones.split(',').map((item) => item.trim()).filter(Boolean),
                              },
                            }
                            if (form.instructions.trim() !== '') patch.profile.instructions = form.instructions.trim()
                            onUpdate({ roleId: role.id, summary: form.summary.trim(), patch })
                          },
                        },
                        busy ? '保存中…' : '保存到全局库',
                      ),
                    ),
                  )
                : null,
            ),
          ),
        ),
  )
}

/**
 * 把"用蓝图建队"变成一段可复制的指令序列。
 *
 * 面板不替模型调队长工具（actor 是 captain），所以这里只产出"请按顺序调用"的文本；
 * 校验只做三件本地能确定的事：teamId 非空、角色能在项目/全局库里找到、同一 zone 不被两个
 * 新成员同时占用（剩下的写集/在册冲突由 `myteam_appoint` 自己拒）。
 *
 * @param {{ blueprint: any, zoneNames: string[], roleById: Map<string, any>, teamId: string, name: string, goal: string, picks: { roleId: string, zones: string[] }[] }} input
 */
function buildBlueprintInstructions(input) {
  const teamId = String(input.teamId ?? '').trim()
  if (teamId === '') return { error: 'teamId 不能为空' }
  const append = input.append === true
  const name = String(input.name ?? '').trim()
  if (!append && name === '') return { error: '队名不能为空' }
  const picks = input.picks ?? []
  if (picks.length === 0) return { error: '这张蓝图没有队形' }
  const used = new Map()
  for (const pick of picks) {
    if (!input.roleById.has(pick.roleId)) return { error: `角色 ${pick.roleId} 在项目与全局库里都找不到` }
    for (const zone of pick.zones ?? []) {
      if (used.has(zone)) return { error: `zone "${zone}" 被两个新成员同时选中；多实例请把写集切开` }
      used.set(zone, true)
    }
  }
  const lines = []
  if (!append) {
    lines.push(`1) myteam_create_team ${JSON.stringify({ teamId, name, goal: String(input.goal ?? '').trim() })}`)
  }
  picks.forEach((pick, index) => {
    const params = { teamId, roleId: pick.roleId }
    const subset = (pick.zones ?? []).filter((zone) => input.zoneNames.includes(zone))
    if (subset.length > 0) params.zoneSubset = subset
    lines.push(`${append ? index + 1 : index + 2}) myteam_appoint ${JSON.stringify(params)}`)
  })
  return {
    text:
      (append ? `请按顺序追加到已有团队 ${teamId}：\n` : `请按顺序调用（蓝图 ${input.blueprint?.id ?? ''}）：\n`) +
      lines.join('\n'),
  }
}

/**
 * 蓝图 → 预填的建队表单：每个 roster 槽位展开成一行，写集默认取角色声明里落在本项目 zone 的那部分。
 * 多实例（同一角色 ×2）默认写集会撞，表单会把错误标出来，让人手动切片。
 */
function BlueprintInstantiate({ h, blueprint, snapshot, useState }) {
  const zoneMap = snapshot.project?.zones?.zones ?? snapshot.project?.zones ?? {}
  const zoneNames = Object.keys(zoneMap)
  const roleById = new Map()
  for (const role of [...(snapshot.global?.roles ?? []), ...(snapshot.roles ?? [])]) roleById.set(role.id, role)
  const slots = []
  for (const slot of blueprint.roster ?? []) {
    for (let index = 0; index < (slot.count ?? 1); index += 1) {
      slots.push({ key: `${slot.roleId}-${index}`, roleId: slot.roleId })
    }
  }
  const defaultZones = (roleId) => {
    const role = roleById.get(roleId)
    const zones = (role?.writeZones ?? []).filter((zone) => zoneNames.includes(zone))
    return zones
  }
  const [form, setForm] = useState({
    teamId: `team-${blueprint.id}`,
    name: blueprint.name || blueprint.id,
    goal: blueprint.purpose || '',
  })
  const [picks, setPicks] = useState(() => slots.map((slot) => ({ roleId: slot.roleId, zones: defaultZones(slot.roleId) })))
  const [output, setOutput] = useState('')
  const [error, setError] = useState(null)
  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }))
  const toggleZone = (index, zone) => {
    setPicks((previous) =>
      previous.map((pick, at) =>
        at === index
          ? { ...pick, zones: pick.zones.includes(zone) ? pick.zones.filter((item) => item !== zone) : [...pick.zones, zone] }
          : pick,
      ),
    )
    setOutput('')
    setError(null)
  }
  const generate = () => {
    const built = buildBlueprintInstructions({ blueprint, zoneNames, roleById, picks, ...form })
    if (built.error) {
      setError(built.error)
      setOutput('')
      return
    }
    setError(null)
    setOutput(built.text)
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output)
    } catch {
      /* 剪贴板不可用就让人手选 */
    }
  }
  return h(
    'section',
    { className: 'mt-team', style: { marginTop: 10 } },
    h(
      'div',
      { className: 'mt-team-h' },
      h('b', null, `用蓝图建队：${blueprint.name || blueprint.id}`),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-tag' }, `${slots.length} 名`),
    ),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, 'teamId'), h('input', { className: 'mt-input', value: form.teamId, onChange: (event) => set('teamId', event.target.value) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '队名'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => set('name', event.target.value) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '目标（一句话）'), h('input', { className: 'mt-input', value: form.goal, onChange: (event) => set('goal', event.target.value) })),
    ),
    h(
      'div',
      { style: { marginTop: 10 } },
      slots.map((slot, index) => {
        const role = roleById.get(slot.roleId)
        return h(
          'div',
          { key: slot.key, style: { marginBottom: 10 } },
          h('div', { className: 'mt-mono' }, `${role?.name || slot.roleId} · ${slot.roleId}`),
          zoneNames.length === 0
            ? h('div', { className: 'mt-muted-sm' }, '项目没有 zone：先去设置页添加 zone，否则聘任无法切写集。')
            : h(
                'div',
                { className: 'mt-kws' },
                zoneNames.map((zone) =>
                  h(
                    'button',
                    {
                      key: zone,
                      type: 'button',
                      className: `mt-kw${picks[index]?.zones.includes(zone) ? ' primary' : ''}`,
                      onClick: () => toggleZone(index, zone),
                    },
                    zone,
                  ),
                ),
              ),
        )
      }),
    ),
    error ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, error) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h('button', { type: 'button', className: 'mt-btn primary', onClick: generate }, '生成指令'),
      output ? h('button', { type: 'button', className: 'mt-btn', onClick: copy }, '复制') : null,
    ),
    output ? h('pre', { className: 'mt-pre', style: { marginTop: 8 } }, output) : null,
  )
}

function BlueprintTab({ h, snapshot, onSave, message, busy, onGlobalAction, actionMessage, useState }) {
  const global = snapshot.global
  const blueprints = global?.blueprints ?? []
  const workflowName = new Map((global?.workflows ?? []).map((item) => [item.id, item.name || item.id]))
  const gateLabel = { command: '命令验证', review: '审查', archive: '存档' }
  const [editing, setEditing] = useState(null)
  const [instantiateId, setInstantiateId] = useState(null)
  const [form, setForm] = useState({ name: '', purpose: '', roster: '', workflowId: '', concurrency: '3', gates: 'command, review', summary: '' })
  const openForm = (blueprint) => {
    setEditing(blueprint?.id ?? '__new')
    setForm({
      name: blueprint?.name ?? '',
      purpose: blueprint?.purpose ?? '',
      roster: (blueprint?.roster ?? []).map((slot) => `${slot.roleId}×${slot.count}`).join(', '),
      workflowId: blueprint?.workflowId ?? '',
      concurrency: String(blueprint?.defaults?.concurrency ?? 3),
      gates: (blueprint?.defaults?.gates ?? ['command', 'review']).join(', '),
      summary: '',
    })
  }
  const parseRoster = () =>
    form.roster
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const [roleId, count] = item.split('×')
        return { roleId: (roleId ?? '').trim(), count: Number((count ?? '1').trim()) }
      })
  const formNode = h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h('div', { className: 'mt-team-h' }, h('b', null, editing === '__new' ? '新建蓝图' : `编辑 ${editing}`), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '走人类命令：没变不写、变了涨版本留历史')),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '名字'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '用途（一句话）'), h('input', { className: 'mt-input', value: form.purpose, onChange: (event) => setForm({ ...form, purpose: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '队形（roleId×数量，逗号分隔）'), h('input', { className: 'mt-input', value: form.roster, onChange: (event) => setForm({ ...form, roster: event.target.value }), placeholder: 'code-front×2, reviewer×1' })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '工作流 id（可空）'), h('input', { className: 'mt-input', value: form.workflowId, onChange: (event) => setForm({ ...form, workflowId: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '并发 1-8'), h('input', { className: 'mt-input', value: form.concurrency, onChange: (event) => setForm({ ...form, concurrency: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '门禁（command/review/archive，逗号分隔）'), h('input', { className: 'mt-input', value: form.gates, onChange: (event) => setForm({ ...form, gates: event.target.value }) })),
    ),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '改动摘要（必填）'), h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) })),
    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn primary',
          disabled: busy,
          onClick: () =>
            onSave(editing, {
              id: editing,
              summary: form.summary.trim(),
              draft: {
                name: form.name.trim(),
                purpose: form.purpose.trim(),
                roster: parseRoster(),
                workflowId: form.workflowId.trim() === '' ? null : form.workflowId.trim(),
                defaults: {
                  concurrency: Number(form.concurrency),
                  boardColumns: ['planned', 'running', 'gate', 'done', 'cancelled'],
                  laneBy: 'member',
                  gates: form.gates.split(',').map((item) => item.trim()).filter(Boolean),
                },
              },
            }),
        },
        busy ? '保存中…' : '保存蓝图',
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setEditing(null) }, '收起'),
    ),
  )

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(null) }, '新建蓝图'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, `${blueprints.length} 张`),
    ),
    editing ? formNode : null,
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.blueprintError
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到蓝图库：${global.blueprintError}`)
      : null,
    blueprints.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '蓝图库是空的'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '蓝图只存引用：队形写角色 id + 数量，挂一个工作流 id；改角色或工作流不会改蓝图，',
            h('br'),
            '也不会改已经建好的队。文件在 ',
            h('span', { className: 'mt-mono' }, `${global?.root ?? ''}/blueprints/<id>.json`),
            '（契约 06）。',
          ),
        )
      : h(
          'div',
          { className: 'mt-def-roles', style: { marginTop: 4 } },
          blueprints.map((blueprint) =>
            h(
              'section',
              { key: blueprint.id, className: 'mt-team' },
              h(
                'div',
                { className: 'mt-team-h' },
                h('b', null, blueprint.name || blueprint.id),
                h('span', { className: 'mt-tag mt-mono' }, blueprint.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, blueprint.origin ?? 'user'),
                blueprint.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                blueprint.version ? h('span', { className: 'mt-tag' }, `v${blueprint.version}`) : null,
                blueprint.builtin ? null : h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(blueprint) }, '编辑'),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mt-btn primary',
                    onClick: () => setInstantiateId(instantiateId === blueprint.id ? null : blueprint.id),
                  },
                  instantiateId === blueprint.id ? '收起建队' : '用蓝图建队',
                ),
                ...definitionActions(h, 'blueprint', blueprint.id, { builtin: blueprint.builtin, onGlobalAction }),
              ),
              h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, blueprint.purpose ?? '（没有写用途）'),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '队形'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  blueprint.roster.length === 0
                    ? '（空）'
                    : blueprint.roster.map((slot) => `${slot.roleId} ×${slot.count}`).join('  '),
                ),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '工作流'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  blueprint.workflowId ? `${workflowName.get(blueprint.workflowId) ?? blueprint.workflowId}` : '（未挂）',
                ),
              ),
              blueprint.defaults
                ? h(
                    'div',
                    { className: 'mt-def-zone' },
                    h('span', { className: 'mt-k' }, '默认'),
                    h(
                      'span',
                      { className: 'mt-v mt-mono' },
                      `并发 ${blueprint.defaults.concurrency} · ${(blueprint.defaults.boardColumns ?? []).length} 列 · ${blueprint.defaults.laneBy} · 门禁 ${(blueprint.defaults.gates ?? []).map((gate) => gateLabel[gate] ?? gate).join(' → ') || '无'}`,
                    ),
                  )
                : null,
              blueprint.hash
                ? h('div', { className: 'mt-def-zone' }, h('span', { className: 'mt-k' }, 'hash'), h('span', { className: 'mt-v mt-mono' }, String(blueprint.hash).slice(0, 20)))
                : null,
              instantiateId === blueprint.id ? h(BlueprintInstantiate, { key: 'instantiate', h, blueprint, snapshot, useState }) : null,
            ),
          ),
        ),
  )
}

function WorkflowTab({ h, snapshot, onSave, message, busy, onGlobalAction, actionMessage, useState }) {
  const global = snapshot.global
  const workflows = global?.workflows ?? []
  const blueprintUse = new Map()
  for (const blueprint of global?.blueprints ?? []) {
    if (blueprint.workflowId) blueprintUse.set(blueprint.workflowId, (blueprintUse.get(blueprint.workflowId) ?? 0) + 1)
  }
  const gateLabel = { command: '命令验证', review: '审查', archive: '存档' }
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ name: '', goal: '', completionCondition: '', gates: 'command, review', templates: '[]', summary: '' })
  const openForm = (workflow) => {
    setEditing(workflow?.id ?? '__new')
    setForm({
      name: workflow?.name ?? '',
      goal: workflow?.goal ?? '',
      completionCondition: workflow?.completionCondition ?? '',
      gates: (workflow?.gates ?? ['command', 'review']).join(', '),
      templates: JSON.stringify(
        (workflow?.templateDefs ?? []).length > 0
          ? workflow.templateDefs
          : [
              { key: 'T1', title: '定契约', roleId: 'code-front', count: 1, deps: [], gates: ['command'], acceptance: ['契约存在'] },
              { key: 'T2', title: '实现', roleId: 'code-front', count: 1, deps: ['T1'], gates: ['command'], acceptance: ['能跑'] },
            ],
        null,
        2,
      ),
      summary: '',
    })
  }
  const formNode = h(
    'section',
    { className: 'mt-team', style: { marginBottom: 12 } },
    h('div', { className: 'mt-team-h' }, h('b', null, editing === '__new' ? '新建工作流' : `编辑 ${editing}`), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '模板是 JSON；依赖会按 dag 判环')),
    h(
      'div',
      { className: 'mt-form' },
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '名字'), h('input', { className: 'mt-input', value: form.name, onChange: (event) => setForm({ ...form, name: event.target.value }) })),
      h('label', { className: 'mt-field' }, h('span', { className: 'mt-field-k' }, '门禁链（逗号分隔）'), h('input', { className: 'mt-input', value: form.gates, onChange: (event) => setForm({ ...form, gates: event.target.value }) })),
    ),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '目标'), h('textarea', { className: 'mt-input', rows: 2, value: form.goal, onChange: (event) => setForm({ ...form, goal: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '完成条件'), h('textarea', { className: 'mt-input', rows: 2, value: form.completionCondition, onChange: (event) => setForm({ ...form, completionCondition: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, 'TaskTemplate（JSON 数组）'), h('textarea', { className: 'mt-input mt-mono', rows: 8, value: form.templates, onChange: (event) => setForm({ ...form, templates: event.target.value }) })),
    h('label', { className: 'mt-field', style: { marginTop: 8 } }, h('span', { className: 'mt-field-k' }, '改动摘要（必填）'), h('input', { className: 'mt-input', value: form.summary, onChange: (event) => setForm({ ...form, summary: event.target.value }) })),
    message ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, message) : null,
    h(
      'div',
      { className: 'mt-actions', style: { marginTop: 8 } },
      h(
        'button',
        {
          type: 'button',
          className: 'mt-btn primary',
          disabled: busy,
          onClick: () => {
            let templates
            try {
              templates = JSON.parse(form.templates)
            } catch (cause) {
              window.alert('TaskTemplate 不是合法 JSON：' + (cause instanceof Error ? cause.message : String(cause)))
              return
            }
            onSave(editing, {
              id: editing,
              summary: form.summary.trim(),
              draft: {
                name: form.name.trim(),
                goal: form.goal.trim(),
                completionCondition: form.completionCondition.trim(),
                gates: form.gates.split(',').map((item) => item.trim()).filter(Boolean),
                taskTemplates: templates,
              },
            })
          },
        },
        busy ? '保存中…' : '保存工作流',
      ),
      h('button', { type: 'button', className: 'mt-btn', onClick: () => setEditing(null) }, '收起'),
    ),
  )

  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(null) }, '新建工作流'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, `${workflows.length} 个`),
    ),
    editing ? formNode : null,
    actionMessage ? h('div', { className: 'mt-pre', style: { marginBottom: 10 } }, actionMessage) : null,
    global?.workflowError
      ? h('div', { className: 'mt-action-err', style: { marginBottom: 10 } }, `读不到工作流库：${global.workflowError}`)
      : null,
    workflows.length === 0
      ? h(
          'section',
          { className: 'mt-team' },
          h('div', { className: 'mt-team-h' }, h('b', null, '工作流库是空的'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '空库')),
          h(
            'p',
            { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
            '工作流是"活怎么走"：目标、完成条件、门禁链、若干 TaskTemplate 及其依赖。定义不含真实任务；',
            h('br'),
            '实例化之后才在项目里生成 Run 与任务。文件在 ',
            h('span', { className: 'mt-mono' }, `${global?.root ?? ''}/workflows/<id>.json`),
            '（契约 06）。',
          ),
        )
      : h(
          'div',
          { className: 'mt-def-roles', style: { marginTop: 4 } },
          workflows.map((workflow) =>
            h(
              'section',
              { key: workflow.id, className: 'mt-team' },
              h(
                'div',
                { className: 'mt-team-h' },
                h('b', null, workflow.name || workflow.id),
                h('span', { className: 'mt-tag mt-mono' }, workflow.id),
                h('span', { className: 'mt-grow' }),
                h('span', { className: 'mt-tag' }, workflow.origin ?? 'user'),
                workflow.builtin ? h('span', { className: 'mt-tag' }, '内置') : null,
                workflow.version ? h('span', { className: 'mt-tag' }, `v${workflow.version}`) : null,
                workflow.builtin ? null : h('button', { type: 'button', className: 'mt-btn', onClick: () => openForm(workflow) }, '编辑'),
                ...definitionActions(h, 'workflow', workflow.id, { builtin: workflow.builtin, onGlobalAction }),
              ),
              h('p', { className: 'mt-muted-sm', style: { marginTop: 6 } }, workflow.goal ?? '（没有写目标）'),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '完成条件'),
                h('span', { className: 'mt-v' }, workflow.completionCondition ?? '（没有写）'),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '门禁链'),
                h(
                  'span',
                  { className: 'mt-v mt-mono' },
                  workflow.gates.length === 0 ? '无' : workflow.gates.map((gate) => gateLabel[gate] ?? gate).join(' → '),
                ),
              ),
              h(
                'div',
                { className: 'mt-def-zone' },
                h('span', { className: 'mt-k' }, '被引用'),
                h('span', { className: 'mt-v' }, `${blueprintUse.get(workflow.id) ?? 0} 个蓝图`),
              ),
              h(
                'div',
                { className: 'mt-card', style: { marginTop: 8 } },
                workflow.templates.map((template) =>
                  h(
                    'div',
                    { key: template.key, className: 'mt-line' },
                    h(
                      'span',
                      { className: 'mt-line-tx', style: { whiteSpace: 'normal' } },
                      `${template.key} ${template.title} · ${template.roleId}${template.count > 1 ? ` ×${template.count}` : ''}`,
                    ),
                    h(
                      'span',
                      { className: 'mt-line-meta' },
                      `${template.deps.length > 0 ? `依赖 ${template.deps.join(',')} · ` : '无前置 · '}${template.acceptance} AC`,
                    ),
                  ),
                ),
              ),
              workflow.hash
                ? h('div', { className: 'mt-def-zone' }, h('span', { className: 'mt-k' }, 'hash'), h('span', { className: 'mt-v mt-mono' }, String(workflow.hash).slice(0, 20)))
                : null,
            ),
          ),
        ),
  )
}

function renderGlobalLibrary(props) {
  const { h, snapshot, useState, onUpdate, onSaveBlueprint, blueprintMessage, onSaveWorkflow, workflowMessage, definitionBusy, onGlobalAction, actionMessage, ui } = props
  const [tab, setTab] = useState('roles')
  const global = snapshot.global
  const counts = {
    roles: (global?.roles ?? []).length,
    blueprints: (global?.blueprints ?? []).length,
    workflows: (global?.workflows ?? []).length,
  }
  const tabButton = (id, label) =>
    h(
      'button',
      { type: 'button', className: `mt-btn${tab === id ? ' primary' : ''}`, onClick: () => setTab(id) },
      `${label} ${counts[id]}`,
    )
  return h(
    'div',
    null,
    h(
      'div',
      { className: 'mt-actions', style: { marginBottom: 10 } },
      h('span', { className: 'mt-tag', style: { marginRight: 6 } }, '全局库'),
      tabButton('roles', '角色'),
      tabButton('blueprints', '蓝图'),
      tabButton('workflows', '工作流'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm mt-mono' }, global?.root ?? ''),
    ),
    tab === 'roles'
      ? h(GlobalRoles, { h, snapshot, onUpdate, message: props.roleMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState, ui })
      : tab === 'blueprints'
        ? h(BlueprintTab, { h, snapshot, onSave: onSaveBlueprint, message: blueprintMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState })
        : h(WorkflowTab, { h, snapshot, onSave: onSaveWorkflow, message: workflowMessage, busy: definitionBusy, onGlobalAction, actionMessage, useState }),
  )
}

  // ---- client/views/settings.js ----

/**
 * 设置页：项目字段、存储域名、副作用回执、迁移检查、以及人类命令改 zones。
 *
 * 只读为主；唯一写入口是人类命令 `/myteam_project_update`（表单生成调用），
 * 面板不写 `project.updated` 事件——定义只落文件（D18）。
 */

function renderSettings({
  h,
  snapshot,
  onUpdate,
  message,
  busy,
  onMigrate,
  migrateMessage,
  migrateBusy,
  useState,
  ui,
}) {
  const project = snapshot.project
  const zones = project?.zones?.zones ?? null
  const skeleton = JSON.stringify(
    {
      projectId: project?.projectId ?? 'my-project',
      schemaVersion: project?.schemaVersion ?? 1,
      name: project?.name ?? '项目名',
      zones: { zones: { frontend: ['src/web/**'] }, revision: 1 },
    },
    null,
    2,
  )
  const [zoneName, setZoneName] = useState('')
  const [globs, setGlobs] = useState('')
  const row = (key, value, mono) =>
    h(
      'div',
      { className: 'mt-team-meta', style: { gridTemplateColumns: '110px 1fr' } },
      h('span', { className: 'mt-k' }, key),
      h('span', { className: classNameOf(mono), style: { overflowWrap: 'anywhere' } }, value),
    )
  const classNameOf = (mono) => (mono ? 'mt-v mt-mono' : 'mt-v')

  return h(
    'div',
    null,
    h(ui.Unavailable, { snapshot }),
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, '配置与存储'),
      h('span', { className: 'mt-grow' }),
      h('span', { className: 'mt-muted-sm' }, '定义落文件、运行态落事件（D18）：这里只读，改文件在编辑器里'),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '项目'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag mt-mono' }, project?.initialized ? 'project.json' : '未初始化')),
      row('projectId', project?.projectId ?? '—', true),
      row('name', project?.name ?? '—'),
      row('schemaVersion', String(project?.schemaVersion ?? '—'), true),
      row('zones', zones ? Object.keys(zones).join(' / ') : project?.reason ?? '没有读到 zones'),
      row('角色定义', `${(snapshot.roles ?? []).length} 个（roles/*.json）`),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '存储'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-muted-sm' }, '都是宿主的 storageDomain，路径由宿主决定')),
      row('事件', 'myteam_events / events', true),
      row('记忆', 'myteam_memory / banks + entries', true),
      row('副作用回执', 'myteam_effects / receipts', true),
      row('会话缓存', 'session_projcache（宿主侧）', true),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, '副作用回执'),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-muted-sm' }, '发布记录从这张表来；回执是外部动作的唯一凭据'),
      ),
      snapshot.effects?.error
        ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '读不到回执：' + snapshot.effects.error)
        : (snapshot.effects?.items ?? []).length === 0
          ? h('p', { className: 'mt-muted-sm', style: { marginTop: 8 } }, '还没有回执。')
          : h(
              'div',
              { style: { marginTop: 8 } },
              [...(snapshot.effects.items ?? [])].reverse().map((receipt) =>
                h(
                  'div',
                  { key: receipt.requestKey, className: 'mt-line' },
                  h('span', { className: 'mt-line-tx mt-mono' }, receipt.requestKey),
                  h('span', { className: 'mt-tag' }, receipt.status),
                ),
              ),
            ),
    ),
    h(
      'section',
      { className: 'mt-team' },
      h(
        'div',
        { className: 'mt-team-h' },
        h('b', null, '迁移'),
        h('span', { className: 'mt-grow' }),
        h('span', { className: 'mt-tag mt-mono' }, 'schemaVersion'),
      ),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
        '这个页面只做检查：迁移 = 改写历史文件，必须同时有注册过的升级步骤和一次全量备份；两件都没有时，命令会明确拒绝，而不是"顺手试试"。',
      ),
      h(
        'div',
        { className: 'mt-actions', style: { marginTop: 8 } },
        h(
          'button',
          { type: 'button', className: 'mt-btn', disabled: migrateBusy, onClick: () => onMigrate({ dryRun: true }) },
          migrateBusy ? '检查中…' : '检查可迁移项',
        ),
      ),
      migrateMessage
        ? h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 8 } }, migrateMessage)
        : null,
    ),
    h(
      'section',
      { className: 'mt-team' },
      h('div', { className: 'mt-team-h' }, h('b', null, '怎么改项目设置'), h('span', { className: 'mt-grow' }), h('span', { className: 'mt-tag' }, '只读')),
      h(
        'p',
        { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.8 } },
        '1. 在工作区根目录打开 project.json；2. 改 zones（zone 名 → glob 列表），保存；3. 回面板点「刷新」——快照的 stamp 变了就会重渲染。',
        h('br'),
        '面板只通过人类命令 /myteam_project_update 写（原子替换 + zones.revision + 1），**不写 project.updated 事件**——定义只落文件（D18）。',
      ),
      onUpdate
        ? h(
            'div',
            null,
            h('p', { className: 'mt-muted-sm', style: { marginTop: 10 } }, '或者用人类命令写（原子替换 + zones.revision + 1；不产生事件）：'),
            h(
              'div',
              { className: 'mt-form' },
              h(
                'label',
                { className: 'mt-field' },
                h('span', { className: 'mt-field-k' }, 'zone 名'),
                h('input', { className: 'mt-input', value: zoneName, onChange: (event) => setZoneName(event.target.value), placeholder: 'smoke' }),
              ),
              h(
                'label',
                { className: 'mt-field' },
                h('span', { className: 'mt-field-k' }, 'glob（逗号分隔）'),
                h('input', { className: 'mt-input', value: globs, onChange: (event) => setGlobs(event.target.value), placeholder: 'smoke/**' }),
              ),
            ),
            h(
              'div',
              { className: 'mt-actions', style: { marginTop: 10 } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: busy,
                  onClick: () =>
                    onUpdate({
                      addZones: [
                        {
                          zone: zoneName.trim(),
                          globs: globs
                            .split(',')
                            .map((item) => item.trim())
                            .filter((item) => item !== ''),
                        },
                      ],
                    }),
                },
                busy ? '写入中…' : '添加 zone',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn',
                  disabled: busy,
                  onClick: () => onUpdate({ removeZones: [zoneName.trim()] }),
                },
                '删除 zone',
              ),
            ),
            message
              ? h('div', { className: 'mt-action-err', style: { marginTop: 8 } }, message)
              : null,
            h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap', marginTop: 10 } }, skeleton),
          )
        : h('pre', { className: 'mt-pre', style: { whiteSpace: 'pre-wrap' } }, skeleton),
    ),
  )
}

  // ---- client/views/audit.js ----

/**
 * 审计页：最近事件按 seq 倒序（最新在上）。
 *
 * 79 条事件平铺的时候，这一页只能"从头读到尾"。所以给两个筛子——**事件类型**和**触发者**——
 * 以及每条事件的**实体**：审计要回答的两个问题是"这类事件什么时候发生过"和"这条事件动了谁"。
 */


/**
 * 纯筛选：空串 = 不过滤。抽出来单测，不依赖 React。
 * @param {any[]} events
 * @param {{ type?: string, actorKind?: string }} [filter]
 */
function filterAudit(events, filter = {}) {
  const type = filter.type ?? ''
  const actorKind = filter.actorKind ?? ''
  return (events ?? []).filter((event) => {
    if (type !== '' && event.type !== type) return false
    if (actorKind !== '' && (event.actorKind ?? '') !== actorKind) return false
    return true
  })
}

/** 类型 / 触发者的可选值，按出现次数从多到少——先给最常见的。 */
function choicesOf(events, key) {
  /** @type {Map<string, number>} */
  const counts = new Map()
  for (const event of events ?? []) {
    const value = event[key]
    if (typeof value !== 'string' || value === '') continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
}

function renderAudit({ h, snapshot, useState }) {
  const audit = snapshot.audit
  const [type, setType] = useState('')
  const [actorKind, setActorKind] = useState('')
  if (!audit) {
    return h('div', { className: 'mt-empty' }, snapshot.auditError ? `审计读不到：${snapshot.auditError}` : '没有审计数据。')
  }
  if (audit.length === 0) return h('div', { className: 'mt-empty' }, '事件日志是空的。')

  const shown = filterAudit(audit, { type, actorKind })
  const typeChoices = choicesOf(audit, 'type')
  const actorChoices = choicesOf(audit, 'actorKind')
  const filtered = type !== '' || actorKind !== ''

  return h(
    'div',
    null,
    h(
      'p',
      { className: 'mt-mem-sub' },
      h('span', null, filtered ? `${shown.length} / ${audit.length} 条事件` : `最近 ${audit.length} 条事件`),
      h('i', { className: 'mt-sep' }),
      h('span', null, '按 seq 倒序，最新在上'),
      h('span', { className: 'mt-grow' }),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 240 },
          value: type,
          'aria-label': '按事件类型筛选',
          onChange: (event) => setType(event.target.value),
        },
        h('option', { value: '' }, `全部类型（${audit.length}）`),
        typeChoices.map(([value, count]) => h('option', { key: value, value }, `${value}（${count}）`)),
      ),
      h(
        'select',
        {
          className: 'mt-input',
          style: { width: 'auto', maxWidth: 160 },
          value: actorKind,
          'aria-label': '按触发者筛选',
          onChange: (event) => setActorKind(event.target.value),
        },
        h('option', { value: '' }, '全部触发者'),
        actorChoices.map(([value, count]) => h('option', { key: value, value }, `${value}（${count}）`)),
      ),
    ),
    shown.length === 0
      ? h('div', { className: 'mt-empty', style: { marginTop: 10 } }, '这个筛子下没有事件。')
      : h(
          'div',
          { className: 'mt-card', style: { marginTop: 12 } },
          [...shown].reverse().map((event, index) =>
            h(
              'div',
              { key: event.seq ?? `ev-${index}`, className: 'mt-line' },
              h('span', { className: 'mt-mono', style: { minWidth: 46 } }, `#${event.seq}`),
              h('span', { className: 'mt-line-tx' }, event.type),
              event.entityKind
                ? h(
                    'span',
                    { className: 'mt-mono', style: { opacity: 0.75, marginRight: 8 } },
                    `${event.entityKind} ${event.entityId ? shortId(event.entityId) : '—'}`,
                  )
                : null,
              h('span', { className: 'mt-line-meta' }, `${event.actorKind ?? '—'} · ${timeOf(event.at)}`),
            ),
          ),
        ),
  )
}

  // ---- client/panel.js ----

/**
 * 面板壳：会话绑定、快照轮询、批准 / 解散 / 项目设置 / 定义保存等动作，以及十个页面的分发。
 *
 * 视图实现都在 `views/` 里；这里只保留"操作 + 状态 + 分发"，页面靠 adapter 组件接入：
 * 每个 adapter 把壳里的 props 交给视图渲染函数，并注入 `h` / `useState` / `ui`。
 *
 * `makePanel` 由入口在 factory 里调用一次；生成物把本文件与各模块拼进同一个作用域，
 * 所以视图函数名在这里是自由变量（构建时拼接，不是运行时 import）。
 */


function makePanel({ h, useState, useCallback, useEffect, ui }) {
  let clientCtx = null
  let activeSessionId = null
  /** 左侧栏「MyTeam」= 全局视图 */
  const PANEL_ID = 'myteam'
  /** 会话页签「团队视图」= 项目级视图 */
  const PANEL_PROJECT_ID = 'myteam-project'
  const Icon = ui.Icon

  function ensureStyle() {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID)) return
  const node = document.createElement('style')
  node.id = STYLE_ID
  node.textContent = CSS
  document.head.appendChild(node)
}



// 取数：一次命令 → 解包 → 失败原样上报；轮询 5 秒；stamp/rev 没变就不重渲染。
  function useSnapshot(ctx, sessionId, autoRefresh = false) {
    const [state, setState] = useState({ status: 'loading', snapshot: null, error: null })

    const read = useCallback(async () => {
      const result = await readSnapshot(ctx?.remote?.commands ?? null, sessionId, { quiet: true })
      if (result.status === 'ready') {
        setState((previous) =>
          sameSnapshot(previous.snapshot, result.snapshot)
            ? previous
            : { status: 'ready', snapshot: result.snapshot, error: null },
        )
        return
      }
      setState({ status: result.status, snapshot: null, error: result.error })
    }, [ctx, sessionId])

    useEffect(() => {
      let alive = true
      // 页面在后台时不轮询：既省请求，也不往会话轨迹里堆命令记录。
      const tick = () => {
        if (!alive) return
        if (typeof document !== 'undefined' && document.hidden) return
        void read()
      }
      // 首次挂载读一次（面板总得有数据）。
      tick()
      // 之后**只有显式打开"自动刷新"才轮询**：每次轮询都是一条会话命令，会出现在会话轨迹里，
      // 默认开着会让人以为"agent 又在自动调工具"。默认关，手动刷新按钮一直可用。
      if (!autoRefresh) return () => { alive = false }
      const timer = setInterval(tick, POLL_MS)
      const onVisible = () => {
        if (typeof document !== 'undefined' && !document.hidden) tick()
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
      return () => {
        alive = false
        clearInterval(timer)
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
      }
    }, [read, autoRefresh])

    return { ...state, refresh: read }
  }


  // 视图 adapter：壳里的组件名不变，内部换成"渲染函数 + 注入 h/useState/ui"。
  const Overview = (props) => renderOverview({ ...props, h, ui })
  const Approval = (props) => renderApproval({ ...props, h })
  const Tasks = (props) => renderTasks({ ...props, h, useState, ui })
  const TaskDetail = (props) => renderTaskDetail({ ...props, h, useState, ui })
  const Runs = (props) => renderRuns({ ...props, h, ui })
  const RunDetail = (props) => renderRunDetail({ ...props, h })
  const Team = (props) => renderTeam({ ...props, h, useState, ui })
  const MemberDetail = (props) => renderMemberDetail({ ...props, h, useState })
  const Knowledge = (props) => renderKnowledge({ ...props, h, ui })
  const KnowledgeDetail = (props) => renderKnowledgeDetail({ ...props, h })
  const Memory = (props) => renderMemory({ ...props, h, ui })
  const Definitions = (props) => renderDefinitions({ ...props, h, ui, useState })
  const GlobalLibrary = (props) => renderGlobalLibrary({ ...props, roleMessage: props.message, h, ui, useState })
  const Settings = (props) => renderSettings({ ...props, h, useState, ui })
  const Audit = (props) => renderAudit({ ...props, h, useState })
  const EmptyProject = ui.EmptyProject

  // ---- 面板本体 -------------------------------------------------------------

function MyTeamPanel({ scope = 'project', sessionId = null, sessionsHook = null } = {}) {
  // 槽位 props 里的 `useXxx` 是绑定好的 hook，**不能复制/展开**（会崩）；ctx 走模块级变量。
  const ctx = clientCtx
  const [view, setView] = useState('overview')
  // 点开的是**成员 id**，不是成员对象：轮询拿回新快照后详情要跟着刷新
  const [openMemberId, setOpenMemberId] = useState(null)
  const [openRunId, setOpenRunId] = useState(null)
  const [openKnowledgeId, setOpenKnowledgeId] = useState(null)
  const [openTaskId, setOpenTaskId] = useState(null)
  // 批准是**人类动作**：二次确认 + 走会话命令（`/myteam_run_start`），不走工具。
  const [confirmingRunId, setConfirmingRunId] = useState(null)
  const [approving, setApproving] = useState(false)
  const [dissolveId, setDissolveId] = useState(null)
  const [dissolveBusy, setDissolveBusy] = useState(false)
  const [dissolveError, setDissolveError] = useState(null)
  const [projectBusy, setProjectBusy] = useState(false)
  const [projectMessage, setProjectMessage] = useState(null)
  const [migrateBusy, setMigrateBusy] = useState(false)
  const [migrateMessage, setMigrateMessage] = useState(null)
  const [globalBusy, setGlobalBusy] = useState(false)
  const [globalMessage, setGlobalMessage] = useState(null)
  const [definitionBusy, setDefinitionBusy] = useState(false)
  const [globalActionMessage, setGlobalActionMessage] = useState(null)
  const [blueprintMessage, setBlueprintMessage] = useState(null)
  const [workflowMessage, setWorkflowMessage] = useState(null)
  const [approveError, setApproveError] = useState(null)
  // 收口 / 终止：人拥有的两个动作（设计 02 §二）。kind 只在这两个值之间。
  const [runAct, setRunAct] = useState(null)
  const [runActBusy, setRunActBusy] = useState(false)
  const [runActError, setRunActError] = useState(null)
  // 叫停成员：只停当前回合，不写业务事件（设计 02 §二 S04）
  const [memberStopConfirming, setMemberStopConfirming] = useState(null)
  const [memberStopBusy, setMemberStopBusy] = useState(false)
  const [memberStopError, setMemberStopError] = useState(null)
  const [memberStopNotice, setMemberStopNotice] = useState(null)
  // 手动初始化项目：自动初始化只在会话创建时跑（且要会话头是 myteam）。
  // 这条是人的兜底入口（/myteam_project_init），不依赖模型。
  const [initBusy, setInitBusy] = useState(false)
  const [initError, setInitError] = useState(null)
  const [initNotice, setInitNotice] = useState(null)
  // 会话从哪来：页签给了 sessionId 就用它；左侧栏面板没有 sessionId，回落到模块缓存，
  // 再不行取会话列表的第一项（最近活跃的那个）。
  const sessionIds = typeof sessionsHook === 'function' ? sessionsHook((value) => value?.ids ?? null) : null
  const fallbackSessionId = Array.isArray(sessionIds) && sessionIds.length > 0 ? sessionIds[0] : null
  const sessionOfPanel =
    typeof sessionId === 'string' && sessionId !== '' ? sessionId : activeSessionId ?? fallbackSessionId
  if (typeof sessionId === 'string' && sessionId !== '') activeSessionId = sessionId
  // 自动刷新默认关：每次刷新都是一条会话命令，会写进会话轨迹（看起来像 agent 在自动调工具）
  const [autoRefresh, setAutoRefresh] = useState(false)
  const { status, snapshot, error, refresh } = useSnapshot(ctx, sessionOfPanel, autoRefresh)

  const approveRun = useCallback(
    async (runId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setApproveError('客户端没有拿到 ctx.remote.commands，无法批准')
        return
      }
      setApproving(true)
      setApproveError(null)
      try {
        const line = `/myteam_run_start ${JSON.stringify({ runId })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setApproveError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setApproveError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setApproveError(result.text ?? '命令返回失败但没有说明')
          return
        }
        setConfirmingRunId(null)
        await refresh()
      } catch (cause) {
        setApproveError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setApproving(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const actOnRun = useCallback(
    async (kind, runId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setRunActError('客户端没有拿到 ctx.remote.commands，无法执行')
        return
      }
      setRunActBusy(true)
      setRunActError(null)
      try {
        const args = kind === 'close' ? { runId } : { runId, reason: '人类在面板上终止' }
        const command = kind === 'close' ? '/myteam_run_close' : '/myteam_run_cancel'
        const line = `${command} ${JSON.stringify(args)}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setRunActError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setRunActError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setRunActError(result.text ?? '命令返回失败但没有说明')
          return
        }
        setRunAct(null)
        await refresh()
      } catch (cause) {
        setRunActError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setRunActBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const stopMember = useCallback(
    async (memberId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setMemberStopError('客户端没有拿到 ctx.remote.commands，无法停止')
        return
      }
      setMemberStopBusy(true)
      setMemberStopError(null)
      setMemberStopNotice(null)
      try {
        const line = `/myteam_member_stop ${JSON.stringify({ memberId })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setMemberStopError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) {
          setMemberStopError('宿主没有返回执行结果（命令未解析）')
          return
        }
        if (result.kind === 'error') {
          setMemberStopError(result.text ?? '停止失败但没有说明')
          return
        }
        setMemberStopConfirming(null)
        setMemberStopNotice(result.text ?? '已打断')
        await refresh()
      } catch (cause) {
        setMemberStopError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setMemberStopBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  // 手动初始化当前项目：人按的按钮，走 /myteam_project_init（不经过模型）。
  const runProjectInit = useCallback(async () => {
    const remote = ctx?.remote?.commands
    if (!remote || typeof remote.execute !== 'function') {
      setInitError('客户端没有拿到 ctx.remote.commands，无法初始化')
      return
    }
    const target = sessionOfPanel
    if (!target) {
      setInitError('没有绑定会话，拿不到工作区')
      return
    }
    setInitBusy(true)
    setInitError(null)
    setInitNotice(null)
    try {
      const execution = await remote.execute(target, '/myteam_project_init {}', [], new AbortController().signal)
      if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
        setInitError(`命令失败：${execution.error?.message ?? '没有说明'}`)
        return
      }
      const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
      const result = unwrapped?.result
      if (!result) {
        setInitError('宿主没有返回执行结果（命令未解析）')
        return
      }
      if (result.kind === 'error') {
        setInitError(result.text ?? '初始化失败但没有说明')
        return
      }
      setInitNotice(result.text ?? '已初始化')
      await refresh()
    } catch (cause) {
      setInitError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setInitBusy(false)
    }
  }, [ctx, sessionOfPanel, refresh])

  const counts = snapshot?.totals ?? null
  const go = (id) => setView(id)
  const openMember = snapshot?.members?.find((member) => member.id === openMemberId) ?? null
  const openTeam = openMember ? snapshot?.teams?.find((team) => team.id === openMember.teamId) ?? null : null
  const openRun = snapshot?.runs?.find((run) => run.id === openRunId) ?? null
  const openKnowledge = snapshot?.knowledge?.find((entry) => entry.id === openKnowledgeId) ?? null
  const openTask = snapshot?.board?.tasks?.find((task) => task.id === openTaskId) ?? null

  const doDissolve = useCallback(
    async (teamId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setDissolveError('客户端没有拿到 ctx.remote.commands，无法解散')
        return
      }
      setDissolveBusy(true)
      setDissolveError(null)
      try {
        const line = `/myteam_dissolve ${JSON.stringify({ teamId, reason: '面板确认解散' })}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        if (execution && typeof execution === 'object' && 'ok' in execution && execution.ok === false) {
          setDissolveError(`命令失败：${execution.error?.message ?? '没有说明'}`)
          return
        }
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (result?.kind === 'error') {
          setDissolveError(result.text ?? '解散失败')
          return
        }
        setDissolveId(null)
        await refresh()
      } catch (cause) {
        setDissolveError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setDissolveBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runProjectUpdate = useCallback(
    async (payload) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setProjectMessage('客户端没有拿到 ctx.remote.commands，改不了项目设置')
        return
      }
      setProjectBusy(true)
      setProjectMessage(null)
      try {
        const line = `/myteam_project_update ${JSON.stringify(payload)}`
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        const unwrapped =
          execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (result?.kind === 'error') {
          setProjectMessage(result.text ?? '没有改成')
          return
        }
        setProjectMessage(result?.text ?? '已写入 project.json')
        await refresh()
      } catch (cause) {
        setProjectMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setProjectBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runDefinitionSave = useCallback(
    async (command, payload, setMessage) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setMessage('客户端没有拿到 ctx.remote.commands')
        return
      }
      setDefinitionBusy(true)
      setMessage(null)
      try {
        const execution = await remote.execute(
          activeSessionId,
          `${command} ${JSON.stringify(payload)}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        setMessage(result?.text ?? '没有返回内容')
        await refresh()
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setDefinitionBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runMemberLog = useCallback(
    async (sessionId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') return { error: '客户端没有拿到 ctx.remote.commands' }
      try {
        const execution = await remote.execute(
          activeSessionId,
          `/myteam_member_log ${JSON.stringify({ sessionId })}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) return { error: '宿主没有返回结果' }
        if (result.kind === 'error') return { error: result.text ?? '读取失败' }
        const lines = String(result.text ?? '').split('\n').slice(1)
        return { text: result.text ?? '', lines: lines.length > 0 ? lines : [result.text ?? ''] }
      } catch (cause) {
        return { error: cause instanceof Error ? cause.message : String(cause) }
      }
    },
    [ctx, activeSessionId],
  )

  const runAgentLog = useCallback(
    async (sessionId) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') return { error: '客户端没有拿到 ctx.remote.commands' }
      try {
        const execution = await remote.execute(
          activeSessionId,
          `/myteam_agent_log ${JSON.stringify({ sessionId })}`,
          [],
          new AbortController().signal,
        )
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        if (!result) return { error: '宿主没有返回结果' }
        if (result.kind === 'error') return { error: result.text ?? '读取失败' }
        const lines = String(result.text ?? '').split('\n').slice(1)
        return { text: result.text ?? '', lines: lines.length > 0 ? lines : [result.text ?? ''] }
      } catch (cause) {
        return { error: cause instanceof Error ? cause.message : String(cause) }
      }
    },
    [ctx, activeSessionId],
  )

  const runGlobalAction = useCallback(
    async (command, payload) => {
      const line =
        command === 'copy' ? `/myteam_global_copy ${JSON.stringify(payload)}` : `/myteam_global_archive ${JSON.stringify(payload)}`
      await runDefinitionSave(line.split(' ')[0], payload, setGlobalActionMessage)
    },
    [runDefinitionSave],
  )


  const runGlobalUpdate = useCallback(
    async (payload) => {
      const remote = ctx?.remote?.commands
      if (!remote || typeof remote.execute !== 'function') {
        setGlobalMessage('客户端没有拿到 ctx.remote.commands，改不了全局角色')
        return
      }
      setGlobalBusy(true)
      setGlobalMessage(null)
      try {
        const line = '/myteam_global_role_update ' + JSON.stringify(payload)
        const execution = await remote.execute(activeSessionId, line, [], new AbortController().signal)
        const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
        const result = unwrapped?.result
        setGlobalMessage(result?.text ?? '没有返回内容')
        await refresh()
      } catch (cause) {
        setGlobalMessage(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setGlobalBusy(false)
      }
    },
    [ctx, activeSessionId, refresh],
  )

  const runMigrate = useCallback(async (payload) => {
    const remote = ctx?.remote?.commands
    if (!remote || typeof remote.execute !== 'function') {
      setMigrateMessage('客户端没有拿到 ctx.remote.commands，跑不了迁移检查')
      return
    }
    setMigrateBusy(true)
    setMigrateMessage(null)
    try {
      const execution = await remote.execute(
        activeSessionId,
        `/myteam_migrate ${JSON.stringify(payload)}`,
        [],
        new AbortController().signal,
      )
      const unwrapped = execution && typeof execution === 'object' && 'value' in execution ? execution.value : execution
      const result = unwrapped?.result
      setMigrateMessage(
        result?.text ??
          `宿主没有返回执行结果（命令未解析）。返回的键：${
            unwrapped && typeof unwrapped === 'object' ? Object.keys(unwrapped).join('/') : String(unwrapped)
          }`,
      )
    } catch (cause) {
      setMigrateMessage(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setMigrateBusy(false)
    }
  }, [ctx, activeSessionId])

  const body = (() => {
    if (status === 'loading') {
      return h(
        'div',
        { className: 'mt-skel' },
        h('i', { style: { width: '38%' } }),
        h('i', { style: { width: '64%' } }),
        h('i', { style: { width: '52%' } }),
        h('i', { style: { width: '70%' } }),
      )
    }
    if (status === 'needs-session' || status === 'error') {
      return h(
        'div',
        { className: 'mt-state-card' },
        h('h2', { className: 'mt-h2' }, status === 'needs-session' ? '还没有绑定会话' : '面板读不到数据'),
        h('p', { className: 'mt-muted-sm', style: { marginTop: 8, lineHeight: 1.7 } }, error),
        h(
          'div',
          { className: 'mt-actions', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'mt-btn primary', onClick: refresh }, '重试'),
        ),
        status === 'needs-session'
          ? h('p', { className: 'mt-muted-sm', style: { marginTop: 10 } }, '在任意会话的顶栏点一下「团队」，再回到这里。')
          : null,
      )
    }
    if (snapshot?.project && snapshot.project.initialized === false) {
      return h(EmptyProject, { project: snapshot.project, onRefresh: refresh })
    }
    if (view === 'approval') {
      return h(Approval, {
        snapshot,
        confirmingId: confirmingRunId,
        busy: approving,
        error: approveError,
        onAsk: setConfirmingRunId,
        onApprove: approveRun,
        onCancel: () => setConfirmingRunId(null),
        onOpenRun: (id) => {
          setOpenRunId(id)
          setView('runs')
        },
        // 待裁决任务：裁决卡的指令在任务详情里，所以这里只负责"送过去"
        onOpenTask: (id) => {
          setOpenTaskId(id)
          setView('tasks')
        },
      })
    }
    if (view === 'tasks') {
      if (openTask) return h(TaskDetail, {
        task: openTask,
        members: snapshot?.members ?? [],
        onBack: () => setOpenTaskId(null),
        // 任务详情里「看 Run」：同一份快照里就有那条 Run，切页即可
        onOpenRun: (id) => {
          setOpenRunId(id)
          setView('runs')
        },
      })
      return h(Tasks, { snapshot, onOpen: setOpenTaskId })
    }
    if (view === 'runs') {
      if (openRun) {
      return h(RunDetail, {
        run: openRun,
        snapshot,
        onBack: () => setOpenRunId(null),
        approval: {
          confirming: confirmingRunId === openRun.id,
          busy: approving,
          error: approveError,
          onAsk: (runId) => {
            setApproveError(null)
            setConfirmingRunId(runId)
          },
          onCancel: () => setConfirmingRunId(null),
          onApprove: approveRun,
        },
        actions: {
          pending: runAct,
          busy: runActBusy,
          error: runActError,
          onAsk: (kind, runId) => {
            setRunActError(null)
            setRunAct({ kind, runId })
          },
          onConfirm: (kind, runId) => actOnRun(kind, runId),
          onCancel: () => setRunAct(null),
        },
      })
    }
      return h(Runs, { snapshot, onOpen: setOpenRunId })
    }
    if (view === 'knowledge') {
      if (openKnowledge) return h(KnowledgeDetail, {
        entry: openKnowledge,
        onBack: () => setOpenKnowledgeId(null),
        // 知识里的"来源任务"点进去：同快照里就有那条任务
        onOpenTask: (id) => {
          setOpenTaskId(id)
          setView('tasks')
        },
      })
      return h(Knowledge, { snapshot, onOpen: setOpenKnowledgeId })
    }
    if (view === 'memory') {
      return h(Memory, { snapshot })
    }
    if (view === 'audit') {
      return h(Audit, { snapshot })
    }
    if (view === 'defs') {
      return h(Definitions, {
        snapshot,
        onGlobalAction: runGlobalAction,
        actionMessage: globalActionMessage,
      })
    }
    if (view === 'global') {
      return h(GlobalLibrary, {
        snapshot,
        onUpdate: runGlobalUpdate,
        message: globalMessage,
        busy: globalBusy,
        onSaveBlueprint: (id, payload) => runDefinitionSave('/myteam_blueprint_save', payload, setBlueprintMessage),
        onSaveWorkflow: (id, payload) => runDefinitionSave('/myteam_workflow_save', payload, setWorkflowMessage),
        blueprintMessage,
        workflowMessage,
        definitionBusy,
        onGlobalAction: runGlobalAction,
        actionMessage: globalActionMessage,
      })
    }
    if (view === 'settings') {
      return h(Settings, {
        snapshot,
        onUpdate: runProjectUpdate,
        message: projectMessage,
        busy: projectBusy,
        onMigrate: runMigrate,
        migrateMessage,
        migrateBusy,
      })
    }
    if (view === 'team') {
      if (openMember) {
        return h(MemberDetail, {
          member: openMember,
          teamName: openTeam?.name ?? openTeam?.id ?? null,
          onLoadLog: runMemberLog,
          onBack: () => setOpenMemberId(null),
          stop: {
            confirmingId: memberStopConfirming,
            busy: memberStopBusy,
            error: memberStopError,
            notice: memberStopNotice,
            onAsk: (id) => {
              setMemberStopError(null)
              setMemberStopNotice(null)
              setMemberStopConfirming(id)
            },
            onConfirm: (id) => stopMember(id),
            onCancel: () => setMemberStopConfirming(null),
          },
        })
      }
      return h(Team, {
        snapshot,
        onOpen: setOpenMemberId,
        onGo: go,
        onLoadAgentLog: runAgentLog,
        dissolve: {
          confirmingId: dissolveId,
          busy: dissolveBusy,
          error: dissolveError,
          onAsk: (teamId) => {
            setDissolveError(null)
            setDissolveId(teamId)
          },
          onCancel: () => setDissolveId(null),
          onConfirm: doDissolve,
        },
      })
    }
    return h(Overview, { snapshot, go })
  })()

  const presetInfo = snapshot?.session ?? null
  const commandMissing = typeof error === 'string' && /未解析|not resolved/i.test(error)
  if (scope === 'project' && (commandMissing || (presetInfo && presetInfo.isMyTeam !== true))) {
    return h(
      'div',
      { className: 'mt-root' },
      h(
        'div',
        { className: 'mt-pane', style: { padding: '18px 20px' } },
        h('h2', null, '团队视图不可用'),
        h(
          'p',
          { className: 'mt-muted-sm', style: { lineHeight: 1.9 } },
          '这个会话不是用「MyTeam 团队」预设启动的（预设：',
          h('span', { className: 'mt-mono' }, presetInfo?.preset ?? (commandMissing ? '非 MyTeam（命令未注册）' : '未知')),
          '），所以这里不读当前项目，也不会自动初始化项目。',
          h('br'),
          '全局库仍然可以看：左侧栏「MyTeam」。',
        ),
      ),
    )
  }
  if (scope === 'global') {
    return h(
      'div',
      { className: 'mt-root' },
      h(
        'div',
        { className: 'mt-pane', style: { padding: '18px 20px' } },
        h(
          'header',
          { className: 'mt-hd' },
          h(
            'div',
            null,
            h('h2', null, '全局库', h('span', { className: 'mt-scope' }, '· 与当前项目分开')),
            h('p', { className: 'mt-sub' }, h('span', null, '全局角色 / 蓝图 / 工作流；改这里不会改任何项目。要在项目里用，从项目的定义页「从全局库引入角色」或团队页建队发起')),
          ),
          h(
            'div',
            { className: 'mt-hd-r' },
            h('button', { type: 'button', className: 'mt-btn', onClick: () => refresh() }, '刷新'),
          ),
        ),
        snapshot
          ? h(GlobalLibrary, {
              snapshot,
              onUpdate: runGlobalUpdate,
              message: globalMessage,
              busy: globalBusy,
              onSaveBlueprint: (id, payload) => runDefinitionSave('/myteam_blueprint_save', payload, setBlueprintMessage),
              onSaveWorkflow: (id, payload) => runDefinitionSave('/myteam_workflow_save', payload, setWorkflowMessage),
              blueprintMessage,
              workflowMessage,
              definitionBusy,
              onGlobalAction: runGlobalAction,
              actionMessage: globalActionMessage,
            })
          : h('div', { className: 'mt-card' }, error ? `读不到全局库：${error}` : '正在读取全局库…'),
      ),
    )
  }

  return h(
    'div',
    { className: 'mt-root' },
    h(
      'aside',
      { className: 'mt-rail' },
      h('div', { className: 'mt-rail-brand' }, 'mt'),
      NAV.map((item) =>
        h(
          'button',
          {
            key: item.id,
            type: 'button',
            className: `mt-rail-btn${view === item.id ? ' on' : ''}`,
            onClick: () => setView(item.id),
            title: item.label,
          },
          h(Icon, { d: item.icon }),
          h('span', null, item.label),
        ),
      ),
    ),
    h(
      'div',
      { className: 'mt-pane' },
      h(
        'header',
        { className: 'mt-hd' },
        h(
          'div',
          null,
          h(
            'h2',
            null,
            '团队视图',
            h('span', { className: 'mt-scope' }, '· 当前项目'),
            // 会话头偶尔与插件挂载不一致（真机：徽章 MyTeam、工具都在，header 却是 standard）。
            // 这时面板照样可用，但把真实值标出来，避免"为什么和你说的不一样"。
            snapshot?.session?.preset && snapshot.session.preset !== 'myteam'
              ? h(
                  'span',
                  { className: 'mt-scope', title: '会话头的 agentPreset 与插件挂载不一致，面板按“插件可用”展示' },
                  `（会话头：${snapshot.session.preset}）`,
                )
              : null,
          ),
          snapshot?.project?.initialized === false
            ? h(
                'p',
                { className: 'mt-sub' },
                h('span', null, '项目未初始化'),
                h('i'),
                h('span', null, '让队长调用 myteam_init，或点右上「初始化项目」（人类入口，不需要模型）'),
              )
            : h(
            'p',
            { className: 'mt-sub' },
            h('span', null, `${counts?.teamsActive ?? counts?.teams ?? '—'} 个团队`),
            h('i'),
            h('span', null, `${counts?.members ?? '—'} 名成员`),
            h('i'),
            h('span', null, `${counts?.tasks ?? '—'} 个任务`),
            h('i'),
            h('span', null, `${counts?.runs ?? '—'} 个 Run`),
            h('i'),
            h('span', null, `${counts?.knowledge ?? '—'} 条知识`),
            h('span', { style: { marginLeft: 6 } }, '数据来自项目事件日志'),
          ),
        ),
        h(
          'div',
          { className: 'mt-hd-r' },
          snapshot?.project?.initialized === false
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mt-btn primary',
                  disabled: initBusy,
                  onClick: () => void runProjectInit(),
                  title: '写 <工作区>/.myteam/project.json（已有就不覆盖）',
                },
                initBusy ? '初始化中…' : '初始化项目',
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'mt-btn',
              title: autoRefresh
                ? '关掉自动刷新（每 30 秒一条会话命令，会写进会话轨迹）'
                : '打开自动刷新（每 30 秒一条会话命令，会写进会话轨迹）',
              onClick: () => setAutoRefresh(!autoRefresh),
            },
            autoRefresh ? '自动刷新：开' : '自动刷新：关',
          ),
          h(
            'button',
            { type: 'button', className: 'mt-ibtn', onClick: () => void refresh(), title: '刷新' },
            h(Icon, { d: 'M20 11a8 8 0 1 0-2 5.5M20 5v6h-6' }),
            h('span', null, '刷新'),
          ),
        ),
      ),
      initError ? h('div', { className: 'mt-card', style: { margin: '10px 14px 0' } }, initError) : null,
      initNotice ? h('div', { className: 'mt-card', style: { margin: '10px 14px 0' } }, initNotice) : null,
      h(
        'div',
        { className: 'mt-bar' },
        snapshot?.project?.initialized === false
          ? h('span', { className: 'mt-chip' }, '等待初始化')
          : [
              h('span', { key: 'rev', className: 'mt-chip' }, `rev ${snapshot?.rev ?? '—'}`),
              h('span', { key: 'cmd', className: 'mt-chip' }, `${counts?.commandsPending ?? 0} 个工作单待处理`),
              h('span', { key: 'active', className: 'mt-chip' }, `${counts?.membersActive ?? 0} 人可接活`),
              snapshot?.degraded
                ? h('span', { key: 'bad', className: 'mt-chip' }, `${counts?.unavailable ?? 0} 个实体异常`)
                : null,
            ],
      ),
      h('div', { className: 'mt-body' }, body),
    ),
  )
}

    /** 左侧栏入口的图标 */
/** 会话页签「团队视图」：项目级视图。只有 MyTeam 预设的会话才读项目数据。 */
function MyTeamProjectView(props) {
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : null
  return h(MyTeamPanel, { scope: 'project', sessionId })
}

function MyTeamIcon() {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: 18,
      height: 18,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('circle', { cx: 8, cy: 9, r: 3 }),
    h('circle', { cx: 16, cy: 15, r: 3 }),
    h('path', { d: 'M8 12v2a3 3 0 0 0 3 3h2' }),
  )
}



  const apply = (ctx) => {
        clientCtx = ctx
        ensureStyle()

        // 中央面板（keyed）：左侧栏「MyTeam」→ 全局视图
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, (props) =>
            h(MyTeamPanel, { scope: 'global', sessionId: props.sessionId ?? null, sessionsHook: props.useSessions }),
          ),
        )
        // 项目视图：会话页签「团队视图」（不需要左侧栏入口）
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_PROJECT_ID }, (props) => h(MyTeamProjectView, props)),
        )
        // 左侧栏入口
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: 'MyTeam' }, MyTeamIcon),
        )
        // 会话页签：放在「对话 / 轨迹」后面（项目级视图的唯一入口）
        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register(
            { name: 'conversation.view', id: 'myteam-project', order: 20, label: '团队视图' },
            (props) => h(MyTeamProjectView, props),
          ),
        )
  }

  return { MyTeamPanel, MyTeamProjectView, MyTeamIcon, apply }
}


    const ui = makeCoreComponents({ h, useState })
    const panel = makePanel({ h, useState, useCallback, useEffect, ui })

    return {
      // 客户端的 ctx 也是严格代理：没声明的服务一访问就抛。
      // `remote.X` 要按**命名空间**声明（`remote.commands`），只写 `remote` 不够。
      inject: ['slots', 'layout', 'sessions', 'remote', 'remote.commands'],
      apply(ctx) {
        panel.apply(ctx)
      },
    }
  },
})