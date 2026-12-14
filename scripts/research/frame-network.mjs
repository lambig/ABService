// Playwright exposes a page CDPSession but not its auto-attached child sessions.
// Keep child targets paused until Network/Page observers are registered, including nested OOPIFs.
import { EventEmitter } from "node:events";

class ChildSession extends EventEmitter {
  constructor(parent, sessionId) {
    super();
    this.parent = parent;
    this.sessionId = sessionId;
    this.nextId = 0;
    this.pending = new Map();
    this.receive = (event) => {
      if (event.sessionId !== sessionId) return;
      const message = JSON.parse(event.message);
      if (message.id !== undefined) {
        const waiting = this.pending.get(message.id);
        if (!waiting) return;
        this.pending.delete(message.id);
        clearTimeout(waiting.timer);
        if (message.error) waiting.reject(new Error(message.error.message));
        else waiting.resolve(message.result);
      } else this.emit(message.method, message.params);
    };
    parent.on("Target.receivedMessageFromTarget", this.receive);
  }

  send(method, params = {}) {
    if (this.closed)
      return Promise.reject(new Error("Child CDP session detached"));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Child CDP command timed out: " + method));
      }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.parent
        .send("Target.sendMessageToTarget", {
          sessionId: this.sessionId,
          message: JSON.stringify({ id, method, params }),
        })
        .catch((error) => {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(error);
        });
    });
  }

  dispose() {
    this.closed = true;
    this.parent.off("Target.receivedMessageFromTarget", this.receive);
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error("Child CDP session detached"));
    }
    this.pending.clear();
    this.removeAllListeners();
  }
}

const autoAttach = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: false,
  filter: [{ type: "iframe" }, { exclude: true }],
};

export async function observeFrameSessions(root, observe) {
  const children = new Map();
  const tasks = new Set();
  const errors = [];
  let attached = 0;
  let stopping = false;
  const configure = async (session, name) => {
    observe(session, name);
    session.on("Target.attachedToTarget", (event) => {
      if (event.targetInfo.type !== "iframe") return;
      const child = new ChildSession(session, event.sessionId);
      children.set(event.sessionId, child);
      attached++;
      const task = (async () => {
        try {
          if (!stopping) await configure(child, event.sessionId);
        } catch (error) {
          if (!stopping) errors.push(error.message);
        } finally {
          // An instrumentation failure must not leave the inspected document paused.
          try {
            if (event.waitingForDebugger)
              await child.send("Runtime.runIfWaitingForDebugger");
          } catch (error) {
            if (!stopping) errors.push(error.message);
          }
        }
      })();
      tasks.add(task);
      task.finally(() => tasks.delete(task));
    });
    session.on("Target.detachedFromTarget", (event) => {
      children.get(event.sessionId)?.dispose();
      children.delete(event.sessionId);
    });
    await session.send("Page.enable");
    await session.send("Network.enable");
    await session.send("Target.setAutoAttach", autoAttach);
  };
  const stop = async () => {
    stopping = true;
    try {
      await root.send("Target.setAutoAttach", {
        autoAttach: false,
        waitForDebuggerOnStart: false,
        flatten: false,
      });
    } finally {
      // Dispose even if the root target has already gone away.
      for (const child of children.values()) child.dispose();
      children.clear();
      while (tasks.size) await Promise.all([...tasks]);
    }
  };
  try {
    await configure(root, "main");
    // Existing OOPIFs belong to the source page; finish nested setup before navigation.
    while (tasks.size) await Promise.all([...tasks]);
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
  return {
    get attached() {
      return attached;
    },
    async verify() {
      while (tasks.size) await Promise.all([...tasks]);
      if (errors.length)
        throw new Error(
          "Incomplete iframe instrumentation: " + errors.join("; "),
        );
    },
    stop,
  };
}
