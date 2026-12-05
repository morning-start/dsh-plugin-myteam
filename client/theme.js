/**
 * 面板的样式表：整段作用域 CSS，全部挂在 `.mt-` 下。
 *
 * 从 `client.js` 原样搬出（逐字一致，parity 测试比对）；插入 DOM 的 id 也不变——
 * 改了 STYLE_ID 会在热更新时留下两份样式。
 */

export const STYLE_ID = 'myteam-panel-style'

export const CSS = `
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
