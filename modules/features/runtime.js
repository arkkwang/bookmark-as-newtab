// Feature lifecycle and the three host extension points. No feature semantics.
// setup(ctx) may return a disposer. Subscriptions belong to that setup instance;
// the runtime removes them even if setup fails. Features clean up their own
// listeners/timers on setup failure and in dispose().
export function createFeatureRuntime(features) {
  const enabled = new Map();
  const active = new Map();
  let host = null;
  let latestView = null;
  let queue = Promise.resolve();
  const key = (feature) => `feature.${feature.id}.enabled`;
  const enqueue = (operation) => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };

  async function release(scope) {
    try { await scope.dispose?.(); }
    catch (error) { console.error("features: dispose failed", error); }
    finally {
      scope.before.clear();
      scope.after.clear();
      scope.click.clear();
      scope.slot.remove();
      scope.style?.remove();
    }
  }

  async function prepare(feature) {
    const scope = { before: new Set(), after: new Set(), click: new Set(), slot: document.createElement("div") };
    scope.slot.className = "feature-slot";
    const subscribe = (listeners) => (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    };
    try {
      host.controlsSlot.appendChild(scope.slot);
      if (feature.stylesheet) {
        scope.style = document.createElement("link");
        scope.style.rel = "stylesheet";
        scope.style.href = feature.stylesheet;
        document.head.appendChild(scope.style);
      }
      scope.dispose = await feature.setup({
        controlsSlot: scope.slot,
        controlsElement: host.controlsElement,
        onBeforeRender: subscribe(scope.before),
        onAfterRender: subscribe(scope.after),
        onBookmarkClick: subscribe(scope.click),
      });
      return scope;
    } catch (error) {
      await release(scope);
      throw error;
    }
  }

  function notify(callbacks, value) {
    for (const callback of [...callbacks]) {
      try { callback(value); }
      catch (error) { console.error("features: notification failed", error); }
    }
  }

  return {
    listFeatures: () => features.slice(),
    isEnabled: (id) => enabled.get(id) === true,
    init(context) {
      return enqueue(async () => {
        if (host) throw new Error("Feature runtime is already initialized");
        host = context;
        let stored = {};
        try { stored = await chrome.storage.local.get(features.map(key)); }
        catch (error) { console.warn("features: using default settings", error); }
        for (const feature of features) {
          const value = stored[key(feature)] === undefined ? !!feature.defaultEnabled : !!stored[key(feature)];
          enabled.set(feature.id, false);
          if (!value) continue;
          try {
            active.set(feature.id, await prepare(feature));
            enabled.set(feature.id, true);
          } catch (error) {
            console.error(`features: ${feature.id}.setup failed`, error);
          }
        }
      });
    },
    setEnabled(id, value) {
      return enqueue(async () => {
        const feature = features.find((candidate) => candidate.id === id);
        if (!feature || !host || enabled.get(id) === !!value) return false;
        // Stage setup before committing the preference. Failure leaves the
        // previous enabled state intact; queued transitions cannot overlap.
        const previous = active.get(id);
        const next = value ? await prepare(feature) : null;
        try { await chrome.storage.local.set({ [key(feature)]: !!value }); }
        catch (error) {
          if (next) await release(next);
          throw error;
        }
        const needsRender = !!(previous?.before.size || next?.before.size);
        enabled.set(id, !!value);
        active.delete(id);
        if (previous) await release(previous);
        if (next) {
          active.set(id, next);
          // Visual-only features can activate on the current DOM immediately.
          if (latestView) notify(next.after, latestView);
        }
        return needsRender;
      });
    },
    clearFeatureState(id) {
      return enqueue(async () => {
        const feature = features.find((candidate) => candidate.id === id);
        if (typeof feature?.clear !== "function") return false;
        await feature.clear();
        return !!active.get(id)?.before.size;
      });
    },
    async beforeRender(source) {
      let tree = structuredClone(source);
      // Registration order is deterministic even after toggling a feature.
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (!scope) continue;
        for (const callback of [...scope.before]) {
          const draft = structuredClone(tree);
          try {
            await callback(draft);
            if (active.get(feature.id) === scope) tree = draft;
          } catch (error) {
            console.error(`features: ${feature.id}.beforeRender failed`, error);
          }
        }
      }
      return tree;
    },
    afterRender(items) {
      latestView = items;
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (scope) notify(scope.after, items);
      }
    },
    bookmarkClick(url) {
      for (const feature of features) {
        const scope = active.get(feature.id);
        if (scope) notify(scope.click, url);
      }
    },
    dispose() {
      return enqueue(async () => {
        const scopes = [...active.values()];
        active.clear();
        enabled.clear();
        latestView = null;
        host = null;
        for (const scope of scopes) await release(scope);
      });
    },
  };
}
