import { addListener, clearListeners, setCategories } from "@punyts/core";
import { afterEach, describe, expect, it } from "vitest";
import { createStore } from "./Store.js";

interface Entry {
    category: string;
    message: string;
    details: unknown;
}

describe("Reporting", () => {
    afterEach(() => {
        setCategories(["info", "error", "stack"]);
        clearListeners();
    });

    it("should report sets, links, protection, emits and listeners under state.* with paths and no values", () => {
        // Arrange
        const entries: Entry[] = [];
        setCategories(["state.*"]);
        addListener((_timestamp, category, message, details) => entries.push({ category, message, details }), ["state.*"]);
        const store = createStore<any>({ user: { name: "secret-name-value" }, other: { name: "x" } });
        store.on("$.user.name", () => undefined);

        // Act
        store.set("$.user.name", "another-secret-value");
        store.state.user.name = "third-secret-value";
        store.link("$.alias", "$.user");
        store.link("$.alias", "$.missing");
        store.protect("$.user");
        store.set("$.user.name", "refused-secret-value");
        store.apply("$.other", { name: "applied-secret-value" });

        // Assert
        const lines = entries.map((entry) => `${entry.category} ${entry.message}`);
        expect(lines).toContain("state.store Created store");
        expect(lines).toContain("state.event.create Created event manager");
        expect(lines).toContain("state.listener Added listener for $.user.name");
        expect(lines).toContain("state.set Set $.user.name");
        expect(lines).toContain("state.set.change Changed $.user.name from string to string");
        expect(lines).toContain("state.set Set $.user.name by proxy");
        expect(lines).toContain("state.event.emit Emitted update at $.user.name");
        expect(lines).toContain("state.event.call Called a listener of $.user.name for update");
        expect(lines).toContain("state.link Linked $.alias to $.user");
        expect(lines).toContain("state.link Refused link of $.alias to $.missing: the target is missing");
        expect(lines).toContain("state.protect Protected $.user");
        expect(lines).toContain("state.protect Refused write of $.user.name: protected");
        expect(lines).toContain("state.set Applied 1 keys to $.other");
        const all = JSON.stringify(entries);
        expect(all).not.toContain("secret");
        expect(all).not.toContain("applied");
    });

    it("should report nothing while the state categories are off", () => {
        // Arrange
        const entries: Entry[] = [];
        setCategories(["info", "error"]);
        addListener((_timestamp, category, message, details) => entries.push({ category, message, details }), ["all"]);
        const store = createStore<any>({ user: { name: "a" } });

        // Act
        store.set("$.user.name", "b");

        // Assert
        expect(entries).toEqual([]);
    });
});
