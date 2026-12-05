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

    // BUILD:MODULES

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