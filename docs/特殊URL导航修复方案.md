# Chrome New Tab 书签插件特殊 URL 导航修复方案

## 1. 背景与问题

使用“书签主页 Bookmarks as New Tab”这类扩展，将 Chrome 书签直接展示在新标签页中。

普通 `http://` 和 `https://` 书签点击正常，但 Chrome 的特殊 URL 存在导航限制。

实际遇到两类问题：

1. Chrome 内置页面，例如：

```text
chrome://settings/
chrome://extensions/
chrome://bookmarks/
```

从扩展页面中的普通超链接点击时，无法正常跳转。

2. 第三方扩展内部页面，例如：

```text
chrome-extension://<extension-id>/options.html
```

从该 New Tab 扩展页面点击时也会被 Chrome 拦截。

但同样的 `chrome-extension://...` URL，如果放在 Chrome 原生书签栏中点击，却可以正常打开。

---

# 2. 根因：Chrome 会区分导航由谁发起

问题并不是 URL 本身无效，而是 Chrome 会根据“导航由谁发起”采用不同的安全策略。

大致可以理解为：

```text
普通网页 / 扩展页面中的 <a>
→ Renderer-initiated navigation
→ 带当前页面/扩展的来源
→ 会受到跨扩展、特权 URL 安全限制
```

而 Chrome 原生书签栏：

```text
Chrome Bookmark Bar
→ Browser-initiated navigation
→ 由浏览器 UI 发起
→ 权限更高
→ 可以打开更多特殊 URL
```

这解释了为什么：

```text
chrome-extension://第三方扩展/页面
```

在 New Tab 插件里点不开，但在 Chrome 书签栏里却可以正常打开。

---

# 3. 优化一：Chrome 内置页面 `chrome://`

原插件本质上直接使用：

```html
<a href="chrome://settings/">
```

这种普通链接导航会被 Chrome 拦截。

解决方法是：

当 URL 以：

```text
chrome://
```

开头时，阻止默认 `<a>` 导航：

```js
event.preventDefault();
```

然后改用：

```js
chrome.tabs.update({
  url
});
```

完整逻辑：

```js
if (url.startsWith("chrome://")) {
  event.preventDefault();

  chrome.tabs.update({
    url
  });

  return;
}
```

这样可以直接在当前 New Tab 中打开 Chrome 内置页面。

例如：

```text
chrome://settings/
chrome://extensions/
chrome://bookmarks/
```

都可以正常工作。

---

# 4. 优化二：第三方扩展页面 `chrome-extension://`

这一类比 `chrome://` 更特殊。

例如：

```text
chrome-extension://dhdgffkkebhmkfjojejmpbldmpobfkfo/options.html#nav=dashboard
```

这是 Tampermonkey 的内部页面。

如果使用：

```html
<a href="chrome-extension://...">
```

Chrome 会把导航识别成：

```text
当前 New Tab 扩展
→ 访问另一个扩展
```

因此属于跨扩展导航。

如果目标页面没有通过 `web_accessible_resources` 主动开放，Chrome 会阻止访问。

---

# 5. 为什么 `chrome.tabs.update()` 对第三方扩展不够好

一开始最自然的想法是：

```js
chrome.tabs.update({
  url
});
```

但是 Chromium 的实现中，`tabs.update()` 仍会带上调用扩展的 initiator/source。

因此 Chrome 仍然知道：

```text
来源：
chrome-extension://NewTab插件ID

目标：
chrome-extension://第三方扩展ID
```

于是依然可能触发跨扩展安全限制。

所以：

```text
chrome://
```

适合用 `tabs.update()`。

但第三方：

```text
chrome-extension://
```

需要另一种方式。

---

# 6. 关键发现：`chrome.tabs.create()` 走的是不同路径

`chrome.tabs.create()` 创建的是一个新的顶层 Tab。

在 Chromium 内部，它走的是浏览器侧创建 Tab 和导航的路径。

这种行为更接近：

```text
Chrome 原生书签栏
```

而不是：

```text
当前扩展页面中的 <a>
```

因此对于第三方扩展内部页面：

```js
chrome.tabs.create({
  url
});
```

可以成功打开。

这一点已经实际验证可行。

---

# 7. 左键点击时不希望多出一个 Tab

如果单纯执行：

```js
chrome.tabs.create({
  url
});
```

会变成：

```text
Tab 1：Bookmarks New Tab
Tab 2：第三方扩展页面
```

但用户实际希望的是：

```text
Bookmarks New Tab
→ 直接变成目标页面
```

所以采用：

```text
Create new tab
→ 创建成功
→ Remove current New Tab
```

也就是：

1. 先创建目标 Tab；
2. 确认目标 Tab 创建成功；
3. 再关闭当前 New Tab。

示意代码：

```js
chrome.tabs.getCurrent(currentTab => {
  chrome.tabs.create(
    {
      url,
      active: true,
      index: currentTab && currentTab.index
    },
    () => {
      if (
        !chrome.runtime.lastError &&
        currentTab &&
        currentTab.id != null
      ) {
        chrome.tabs.remove(currentTab.id);
      }
    }
  );
});
```

最终视觉效果几乎等同于：

```text
当前页直接跳转
```

但 Chrome 内部实际执行的是：

```text
创建新的 browser-side navigation
→ 关闭原 New Tab
```

---

# 8. 为什么顺序必须是 create 后 remove

不能这样：

```text
先关闭当前 Tab
→ 再创建目标 Tab
```

因为如果目标 URL 创建失败：

```text
目标页面没打开
+
原 New Tab 也没了
```

正确逻辑必须是：

```text
Create target tab
→ Success
→ Remove old tab
```

如果创建失败：

```text
保留原 New Tab
```

这样更安全。

---

# 9. Ctrl / Cmd 点击的处理

如果用户按：

```text
Ctrl + Click
Cmd + Click
```

通常意味着：

```text
后台打开新标签
+
保留当前页面
```

因此第三方扩展链接可以直接：

```js
if (event.ctrlKey || event.metaKey) {
  event.preventDefault();

  chrome.tabs.create({
    url,
    active: false
  });

  return;
}
```

这正好符合浏览器原生书签习惯。

中键点击也可以通过 `auxclick` 做同样处理。

---

# 10. 最终通用路由策略

推荐按照 URL 类型分别处理。

## 普通网页

```text
http://
https://
```

继续保留原生 `<a>`。

原因是原生链接能自然保留：

```text
左键
Ctrl/Cmd + Click
Shift + Click
中键
右键菜单
复制链接
拖放
```

不要为了统一而把所有 URL 都强行改成 JavaScript 导航。

---

## Chrome 内置页面

```text
chrome://...
```

使用：

```js
chrome.tabs.update({
  url
});
```

优点：

```text
直接替换当前 New Tab
不额外创建标签
```

---

## 当前扩展自己的页面

```text
chrome-extension://当前扩展ID/...
```

属于同源页面。

可以保持原行为，也可以用：

```js
chrome.tabs.update()
```

---

## 第三方扩展页面

```text
chrome-extension://其他扩展ID/...
```

使用：

```js
chrome.tabs.create()
```

普通左键：

```text
Create target
→ Success
→ Close old New Tab
```

Ctrl/Cmd/中键：

```text
Create background tab
→ Keep current New Tab
```

---

# 11. 推荐实现示意

```js
async function openBookmark(event, url) {
  // Chrome 内置页面
  if (url.startsWith("chrome://")) {
    event.preventDefault();

    await chrome.tabs.update({
      url
    });

    return;
  }

  // 第三方扩展页面
  if (
    url.startsWith("chrome-extension://") &&
    !url.startsWith(
      `chrome-extension://${chrome.runtime.id}/`
    )
  ) {
    event.preventDefault();

    // Ctrl / Cmd：后台新标签打开
    if (event.ctrlKey || event.metaKey) {
      await chrome.tabs.create({
        url,
        active: false
      });

      return;
    }

    // 普通左键
    const currentTab = await chrome.tabs.getCurrent();

    chrome.tabs.create(
      {
        url,
        active: true,
        index: currentTab?.index
      },
      () => {
        // 只有创建成功才关闭当前 New Tab
        if (
          !chrome.runtime.lastError &&
          currentTab?.id != null
        ) {
          chrome.tabs.remove(currentTab.id);
        }
      }
    );

    return;
  }

  // 普通 http/https 等 URL
  // 不处理，继续交给原生 <a>
}
```

---

# 12. 权限设计

原插件目前权限为：

```json
"permissions": [
  "bookmarks",
  "favicon"
]
```

这个方案的一个优势是：

通常不需要增加：

```text
tabs
management
debugger
```

等更重权限。

`chrome.tabs.create()`、`chrome.tabs.update()` 和 `chrome.tabs.getCurrent()` 的基础 Tab 操作并不等于必须申请 `"tabs"` 权限。

`"tabs"` 权限主要用于读取更敏感的 Tab 信息，例如：

```text
url
pendingUrl
title
favIconUrl
```

所以这个修复仍然可以保持比较干净的权限模型。

---

# 13. 已验证案例

第三方扩展页面：

```text
chrome-extension://dhdgffkkebhmkfjojejmpbldmpobfkfo/options.html#nav=dashboard
```

即 Tampermonkey Dashboard。

实际现象：

```text
Chrome 原生书签栏点击
→ 可以打开

New Tab 扩展中的普通 <a>
→ 被 Chrome 阻止

chrome.tabs.create()
→ 可以正常打开
```

因此可以确认：

```text
tabs.create()
```

这一方案确实能够解决大量第三方扩展内部页面书签的问题。

---

# 14. 一个重要的技术结论

最终不能简单写成：

```text
所有特殊 URL
→ chrome.tabs.update()
```

因为：

```text
chrome://
```

和：

```text
chrome-extension://第三方扩展/
```

属于不同的安全场景。

正确做法是：

```text
http / https
→ 原生 <a>

chrome://
→ tabs.update()

第三方 chrome-extension://
→ tabs.create()
→ 成功后 remove 当前 New Tab
```

本质上是在根据 Chrome 的导航安全模型，选择不同的导航路径。

---

# 15. 最终效果

修复后，这个 New Tab 书签插件可以更接近 Chrome 原生书签栏的行为：

```text
普通网页书签
✅

Chrome 内置页面
✅

第三方扩展内部页面
✅
```

尤其适合大量保存：

```text
chrome://...
chrome-extension://...
```

这类开发者工具、扩展设置页、扩展 Dashboard 等特殊书签的使用场景。

核心优化可以总结成两句话：

```text
chrome://
→ chrome.tabs.update()

第三方 chrome-extension://
→ chrome.tabs.create()
→ 成功后关闭原 New Tab
```

这两个优化组合后，基本解决了 New Tab 书签插件无法忠实模拟 Chrome 原生书签栏特殊链接行为的问题。
