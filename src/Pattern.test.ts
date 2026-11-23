import { describe, expect, it } from "vitest";
import { compilePattern, matchPattern, patternContains, patternCovers } from "./Pattern.js";
import type { PathPattern } from "./Pattern.js";

const pattern = (source: string): PathPattern => compilePattern(source) as PathPattern;

describe("path patterns", () => {
    it("should match a change at, below and above a pattern with captures", () => {
        // Arrange
        const tasks = pattern("$.data.tasks.{task}.status");

        // Act
        const at = matchPattern(tasks, "$.data.tasks.t1.status");
        const below = matchPattern(tasks, "$.data.tasks.t1.status.code");
        const above = matchPattern(tasks, "$.data.tasks", { t1: { status: "open" }, t2: { status: "done" } });

        // Assert
        expect(at).toEqual([{ path: "$.data.tasks.t1.status", captures: { task: "t1" } }]);
        expect(below).toEqual([{ path: "$.data.tasks.t1.status", captures: { task: "t1" } }]);
        expect(above.map((match) => match.captures["task"])).toEqual(["t1", "t2"]);
    });

    it("should not match a change on another branch", () => {
        // Arrange
        const open = pattern("$.app.children.*.open");

        // Act and Assert
        expect(matchPattern(open, "$.app.children.a.saved")).toEqual([]);
        expect(matchPattern(open, "$.data.x")).toEqual([]);
    });

    it("should keep a literal step that a replaced parent removed", () => {
        // Arrange
        const contacts = pattern("$.data.contacts");

        // Act and Assert
        expect(matchPattern(contacts, "$.data", {})).toEqual([{ path: "$.data.contacts", captures: {} }]);
    });

    it("should refuse patterns that are not paths", () => {
        // Act and Assert
        expect(compilePattern("data.x")).toBeUndefined();
        expect(compilePattern("$.data..x")).toBeUndefined();
        expect(compilePattern("$.data.{a}.{a}")).toBeUndefined();
        expect(compilePattern("$.data.{1x}")).toBeUndefined();
    });

    it("should cover the paths at and below its matches, and none above or beside", () => {
        // Arrange
        const emails = pattern("$.data.contacts.*.email");

        // Act and Assert
        expect(patternCovers(emails, "$.data.contacts.c1.email")).toBe(true);
        expect(patternCovers(emails, "$.data.contacts.c1.email.work")).toBe(true);
        expect(patternCovers(emails, "$.data.contacts.c1")).toBe(false);
        expect(patternCovers(emails, "$.data.contacts.c1.name")).toBe(false);
    });

    it("should contain a pattern only when it covers every path the other covers", () => {
        // Arrange
        const apps = pattern("$.apps.*");

        // Act and Assert
        expect(patternContains(apps, pattern("$.apps.a1.files"))).toBe(true);
        expect(patternContains(apps, pattern("$.apps.{app}"))).toBe(true);
        expect(patternContains(pattern("$.apps.a1"), pattern("$.apps.*"))).toBe(false);
        expect(patternContains(pattern("$.apps.a1.files"), pattern("$.apps.a1"))).toBe(false);
        expect(patternContains(apps, pattern("$.data.x"))).toBe(false);
    });
});
