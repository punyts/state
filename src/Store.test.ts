import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, getRawType } from './Store.js';

describe('Store', () => {
    let store: ReturnType<typeof createStore>;

    beforeEach(() => {
        store = createStore<any>({
            user: {
                name: 'John Doe',
                age: 30,
                address: {
                    city: 'New York',
                    zip: '10001',
                },
            },
            items: [1, 2, 3],
            myFn: () => true
        });
    });

    describe('get', () => {
        it('should retrieve a value by path', () => {
            const name = store.get('$.user.name');
            expect(name).toBe('John Doe');
        });

        it('should retrieve nested objects as proxies', () => {
            const user = store.get('$.user');
            expect(user).toHaveProperty('__isProxy', true);
            expect(user?.name).toBe('John Doe');
        });

        it('should return undefined for non-existent paths', () => {
            const value = store.get('$.nonExistent');
            expect(value).toBeUndefined();
        });
    });

    describe('set', () => {
        it('should keep the order of the keys a set gives, at the path and deeper, as when a child is moved or inserted before others', () => {
            // Arrange
            store.set('$.live', { revision: 3, document: { children: { one: { text: 'One' }, two: { text: 'Two' } } } });
            store.set('$.list', { a: 1, b: 2 });
            const atLive = vi.fn();
            store.on('$.live', atLive);

            // Act
            store.set('$.live', { revision: 4, document: { children: { two: { text: 'Two' }, one: { text: 'One' } } } });
            store.set('$.list', { b: 2, a: 1 });
            store.set('$.list', { x: 0, b: 2, a: 1 });

            // Assert
            expect(Object.keys(store.get('$.live.document.children'))).toEqual(['two', 'one']);
            expect(store.get('$.live.revision')).toBe(4);
            expect(atLive).toHaveBeenCalledTimes(1);
            expect(Object.keys(store.get('$.list'))).toEqual(['x', 'b', 'a']);
        });

        it('should remove a key holding a dot when a set replaces the object without it', () => {
            // Arrange
            store.set('$.read', { value: { values: { 'a.b': 1, 'c.d': 2 } } });

            // Act
            store.set('$.read', { value: { values: { 'a.b': 1 } } });

            // Assert
            expect(Object.keys(store.get('$.read.value.values'))).toEqual(['a.b']);
        });

        it('should reorder the keys of an object a set holds through a value read from the store, dotted keys included', () => {
            // Arrange
            store.set('$.source', { values: { 'a.b': 1, 'c.d': 2 } });
            store.set('$.read', { status: 'ready', value: { values: store.get('$.source.values') } });

            // Act
            store.set('$.read.value', { values: { 'c.d': 3, 'a.b': 1, 'e.f': 4 } });

            // Assert
            expect(Object.keys(store.get('$.read.value.values'))).toEqual(['c.d', 'a.b', 'e.f']);
            expect(store.get('$.read.value.values')['c.d']).toBe(3);
        });

        it('should tell a listener below an object of a value changed by a set that also reorders its keys', () => {
            // Arrange
            store.set('$.node', { columns: { status: { title: 'Status' } }, component: 'table' });
            const atTitle = vi.fn();
            store.on('$.node.columns.status.title', atTitle);

            // Act
            store.set('$.node', { component: 'table', columns: { status: { title: 'State' } } });

            // Assert
            expect(atTitle).toHaveBeenCalledTimes(1);
            expect(store.get('$.node.columns.status.title')).toBe('State');
            expect(Object.keys(store.get('$.node'))).toEqual(['component', 'columns']);
        });

        it('should tell a listener at an object once when a set replaces it, however many keys it adds or removes', () => {
            // Arrange
            store.set('$.lines', { l0: { n: 0 }, gone: { n: -1 } });
            const atLines = vi.fn();
            const atKey = vi.fn();
            store.on('$.lines', atLines);
            store.on('$.lines.l500', atKey);
            const lines = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`l${index}`, { n: index }]));

            // Act
            store.set('$.lines', lines);

            // Assert
            expect(atLines).toHaveBeenCalledTimes(1);
            expect(atLines.mock.calls[0]?.[3]).toBe('update');
            expect(atKey).toHaveBeenCalledTimes(1);
            expect(atKey.mock.calls[0]?.[3]).toBe('insert');
            expect(Object.keys(store.get('$.lines'))).toHaveLength(1000);
        });

        it('should still tell a listener at an object of each key a write adds one at a time', () => {
            // Arrange
            const atUser = vi.fn();
            store.on('$.user', atUser);

            // Act
            store.set('$.user.email', 'john@example.com');
            store.delete('$.user.age');

            // Assert
            expect(atUser.mock.calls.map((call) => call[3])).toEqual(['insert-child', 'delete-child']);
        });

        it('should set a value by path', () => {
            const success = store.set('$.user.name', 'Jane Doe');
            expect(success).toBe(true);
            expect(store.get('$.user.name')).toBe('Jane Doe');
        });

        it('should add new properties to objects', () => {
            const success = store.set('$.user.email', 'jane.doe@example.com');
            expect(success).toBe(true);
            expect(store.get('$.user.email')).toBe('jane.doe@example.com');
        });

        it('should return false if the base path does not exist', () => {
            const success = store.set('$.nonExistent.property', 'value');
            expect(success).toBe(false);
        });

        it('should tell its listeners of a set with always to the value the path already holds, every time', () => {
            // Arrange: a press that sets clicked = true, more than once
            const heard: [unknown, unknown, string, string | undefined][] = [];
            store.set('$.user.clicked', true);
            store.on('$.user.clicked', (_path, value, oldValue, action, origin) => heard.push([value, oldValue, action, origin]));

            // Act
            store.set('$.user.clicked', true, { always: true });
            store.set('$.user.clicked', true, { always: true, origin: 'press' });
            store.set('$.user.clicked', true);
            store.get('$.user').clicked = true;

            // Assert: only the writes that asked are heard
            expect(heard).toEqual([
                [true, true, 'update', undefined],
                [true, true, 'update', 'press']
            ]);
        });

        it('should keep the children a set of an object leaves as they were silent', () => {
            // Arrange
            const heard: string[] = [];
            store.on('$.user.name', (path) => heard.push(path));
            store.on('$.user.age', (path) => heard.push(path));

            // Act: replace and merge the user, its name kept
            store.set('$.user', { name: 'John Doe', age: 31, address: { city: 'New York', zip: '10001' } });
            store.apply('$.user', { name: 'John Doe' });

            // Assert
            expect(heard).toEqual(['$.user.age']);
        });

        it('should replace an object with a list and a list with an object, telling the listeners at the path', () => {
            // Arrange
            const heard: [string, unknown][] = [];
            store.set('$.user.press', { command: 'go' });
            store.on('$.user.press', (path, value) => heard.push([path, JSON.parse(JSON.stringify(value))]));

            // Act
            const listed = store.set('$.user.press', [{ command: 'go' }, { command: 'undo' }]);
            const list = JSON.parse(JSON.stringify(store.get('$.user.press')));
            const objected = store.set('$.user.press', { command: 'redo' });

            // Assert
            expect(listed).toBe(true);
            expect(list).toEqual([{ command: 'go' }, { command: 'undo' }]);
            expect(Array.isArray(store.get('$.user.press'))).toBe(false);
            expect(objected).toBe(true);
            expect(JSON.parse(JSON.stringify(store.get('$.user.press')))).toEqual({ command: 'redo' });
            expect(heard).toEqual([
                ['$.user.press', [{ command: 'go' }, { command: 'undo' }]],
                ['$.user.press', { command: 'redo' }]
            ]);
        });

        it('should replace the contents if a set', () => {
            const user = {
                name: 'Jim Doe',
                age: 50,
            };

            const success = store.set("$.user", user);
            expect(success).toBe(true);

            //since the user already exists, the props are applied so not a ref match
            expect(store.get("$.user").__isRefMatch(user)).toBe(false);

            expect(store.get("$.user")).toEqual({
                name: 'Jim Doe',
                age: 50,
            });
        });
    });

    describe('apply', () => {
        it('should merge using the proxy', () => {
            const user = store.get("$.user");
            user.__apply({ name: 'Jim Doe' });
            expect(store.get('$.user.name')).toBe('Jim Doe');
        });
    });

    describe('applyIf', () => {
        it('should only apply properties that do not exist', () => {
            store.applyIf('$.user', { age: 40, gender: 'female' });
            expect(store.get('$.user.age')).toBe(30); // Existing property remains unchanged
            expect(store.get('$.user.gender')).toBe('female'); // New property is added
        });

        it('should only apply properties that do not exist using the proxy', () => {
            const user = store.get("$.user");
            user.__applyIf({ name: 'Jim Doe', phone: '555-5555' });
            expect(store.get('$.user.name')).toBe('John Doe');
            expect(store.get('$.user.phone')).toBe('555-5555');
        });

        it('should not write to console.log when applying', () => {
            // Arrange
            const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

            try {
                // Act
                store.applyIf('$.user', { gender: 'female', address: { country: 'US' } });

                // Assert
                expect(logSpy).not.toHaveBeenCalled();
            }
            finally {
                logSpy.mockRestore();
            }
        });
    });

    describe('event listeners', () => {
        it('should trigger listeners on property change', () => {
            const listener = vi.fn();
            store.on('$.user.name', listener);

            store.set('$.user.name', 'Jane Doe');
            expect(listener).toHaveBeenCalledWith('$.user.name', 'Jane Doe', 'John Doe', "update");
        });

        it('should trigger listeners for wildcard paths', () => {
            const listener = vi.fn();
            store.on('$.user.address.$all', listener);

            store.set('$.user.address.city', 'Los Angeles');
            expect(listener).toHaveBeenCalledWith('$.user.address.city', 'Los Angeles', 'New York', "update");
        });

        it('should remove listeners', () => {
            const listener = vi.fn();
            store.on('$.user.name', listener);
            store.off('$.user.name', listener);

            store.set('$.user.name', 'Jane Doe');
            expect(listener).not.toHaveBeenCalled();
        });

        it('should emit replace on the $.-prefixed path when store.replace is given an unprefixed path', () => {
            // Arrange
            store.set('users', { alice: { age: 1 } });
            const listener = vi.fn();
            store.on('$.users', listener);

            // Act
            store.replace('users', { bob: { age: 2 } });

            // Assert
            expect(listener).toHaveBeenCalledTimes(1);
            const [path, value, , action] = listener.mock.calls[0];
            expect(path).toBe('$.users');
            expect(action).toBe('replace');
            expect(value.__path).toBe('$.users');
            expect(store.get('$.users.bob.age')).toBe(2);
            expect(store.get('$.users.alice')).toBeUndefined();
        });

        it('should emit replace on the $.-prefixed path when replacing through a proxy', () => {
            // Arrange
            store.set('users', { alice: { age: 1 } });
            const listener = vi.fn();
            store.on('$.users', listener);

            // Act
            store.get('users').__replace({ bob: { age: 2 } });

            // Assert
            expect(listener).toHaveBeenCalledTimes(1);
            const [path, value, , action] = listener.mock.calls[0];
            expect(path).toBe('$.users');
            expect(action).toBe('replace');
            expect(value.__path).toBe('$.users');
            expect(store.get('$.users.bob.age')).toBe(2);
        });

        it('should emit insert on the new index then insert-child on the array when pushing a primitive', () => {
            // Arrange (fresh store: replacing the fixture's [1, 2, 3] hits the array-mutator bug fixed in E2.3b)
            store = createStore<any>({});
            expect(store.set('items', ['a'])).toBe(true);
            const calls: string[] = [];
            const indexListener = vi.fn(() => calls.push('index'));
            const arrayListener = vi.fn(() => calls.push('array'));
            store.on('$.items.1', indexListener);
            store.on('$.items', arrayListener);

            // Act
            store.state.items.push('b');

            // Assert
            expect(indexListener).toHaveBeenCalledTimes(1);
            expect(indexListener).toHaveBeenCalledWith('$.items.1', 'b', undefined, 'insert');
            expect(arrayListener).toHaveBeenCalledTimes(1);
            expect(arrayListener.mock.calls[0][0]).toBe('$.items');
            expect(arrayListener.mock.calls[0][3]).toBe('insert-child');
            expect(calls).toEqual(['index', 'array']);
        });

        it('should emit insert-child on the parent when adding a new primitive property', () => {
            // Arrange
            const listener = vi.fn();
            store.on('$.user', listener);

            // Act
            store.set('$.user.nickname', 'JD');

            // Assert
            expect(listener).toHaveBeenCalledTimes(1);
            expect(listener.mock.calls[0][3]).toBe('insert-child');
        });

        it('should resolve a single-segment unprefixed path from the root for every mutator', () => {
            // Arrange
            store = createStore<any>({});

            // Act / Assert
            expect(store.set('users', { alice: 1 })).toBe(true);
            expect(store.get('$.users.alice')).toBe(1);
            store.apply('users', { bob: 2 });
            expect(store.get('$.users.bob')).toBe(2);
            store.applyIf('users', { alice: 99, carol: 3 });
            expect(store.get('$.users.alice')).toBe(1);
            expect(store.get('$.users.carol')).toBe(3);
            expect(store.delete('users')).toBe(true);
            expect(store.get('$.users')).toBeUndefined();
        });

        it('should not emit insert-child when updating an existing primitive property', () => {
            // Arrange
            const listener = vi.fn();
            store.on('$.user', listener);

            // Act
            store.set('$.user.name', 'Jane Doe');

            // Assert
            expect(listener).not.toHaveBeenCalled();
        });
    });

    describe('event listeners proxy', () => {
        it('should trigger listeners on property change', () => {
            const listener = vi.fn();
            const user = store.get("$.user");
            user.__on(".name", listener);
            user.name = 'Jane Doe';
            expect(listener).toHaveBeenCalledWith('$.user.name', 'Jane Doe', 'John Doe', "update");
        });

        it('should trigger listeners for wildcard paths', () => {
            const listener = vi.fn();
            const user = store.get("$.user");
            user.__on(".address.$all", listener);
            user.address.city = 'Los Angeles';
            expect(listener).toHaveBeenCalledWith('$.user.address.city', 'Los Angeles', 'New York', "update");
        });

        it('should add listeners without a path fragment', () => {
            const listener = vi.fn();
            const user = store.get("$.user");
            user.__on(".", listener);
            store.set("$.user", {});
            //the replace emits once at the path; the keys it deletes are not told to the path one by one
            expect(listener).toHaveBeenCalledTimes(1);
            expect(listener).toHaveBeenNthCalledWith(1, "$.user", {}, { "address": { "city": "New York", "zip": "10001" }, "age": 30, "name": "John Doe" }, "update");
            user.__off(".", listener);
            store.set("$.user", user);
            expect(listener).toHaveBeenCalledTimes(1);
        });

        it('should remove listeners', () => {
            const listener = vi.fn();
            const user = store.get("$.user");
            user.__on('.name', listener);
            user.__off('.name', listener);
            user.name = 'Jane Doe';
            expect(listener).not.toHaveBeenCalled();
        });
    });

    describe('isRefMatch', () => {
        it('should check if a proxy is a ref match', () => {
            const user = store.get("$.user");
            const isMatch1 = store.isRefMatch("$.user", user);
            const isMatch2 = store.isRefMatch("$.items", user);
            expect(isMatch1).toBe(true);
            expect(isMatch2).toBe(false);
        });

        it('should check if a proxy is a ref match from the proxy', () => {
            const user = store.get("$.user");
            const isMatch1 = user.__isRefMatch(store.get("$.user"));
            const isMatch2 = user.__isRefMatch(store.get("$.items"));
            expect(isMatch1).toBe(true);
            expect(isMatch2).toBe(false);
        });

        it('should handle non-object source values', () => {
            const user = store.get("$.user");
            const isMatch = user.__isRefMatch("non-object");
            expect(isMatch).toBe(false);
        })
    });

    describe('proxy behavior', () => {
        it('should allow setting properties through proxies', () => {
            const user = store.get('$.user');
            if (user) {
                user.name = 'Jane Doe';
            }
            expect(store.get('$.user.name')).toBe('Jane Doe');
        });

        it('should allow adding properties through proxies', () => {
            const user = store.get('$.user');
            if (user) {
                user.gender = 'female';
            }
            expect(store.get('$.user.gender')).toBe('female');
        });

        it('should trigger events when setting properties through proxies', () => {
            const listener = vi.fn();
            store.on('$.user.name', listener);

            const user = store.get('$.user');
            if (user) {
                user.name = 'Jane Doe';
            }
            expect(listener).toHaveBeenCalledWith('$.user.name', 'Jane Doe', 'John Doe', "update");
        });
    });

    describe('getRawType', () => {
        it('should return the type of a proxied value', () => {
            const myFn = store.get("$.myFn");
            const myFnType = getRawType(myFn);

            expect(myFnType).toBe("function");
        });

        it('should return the type of a non-proxied value', () => {
            const myFn = () => true;
            const myFnType = getRawType(myFn);

            expect(myFnType).toBe("function");
        });

        it('should return the type of a undefined value', () => {
            const myType = getRawType(undefined);

            expect(myType).toBe("undefined");
        });
    });

    describe('edge cases', () => {
        it('should handle setting non-object values on objects', () => {
            const success = store.set('$.user', 'Not an object');
            expect(success).toBe(true);
            expect(store.get('$.user')).toBe('Not an object');
        });

        it('should handle setting values on arrays', () => {
            const success = store.set('$.items.1', 42);
            expect(success).toBe(true);
            expect(store.get('$.items.1')).toBe(42);
        });

        it('should handle applying state if to arrays', () => {
            store.applyIf('$.items', [7, 8, 9]);
            expect(store.get('$.items')).toEqual([1, 2, 3]); // Existing array remains unchanged
        });

        it('should throw error when missing or non-string path when getting', () => {
            let error1: any;
            let error2: any;
            try {
                const value = store.get(null as unknown as string);
            }
            catch (err) {
                error1 = err;
            }
            try {
                const value = store.get({} as unknown as string);
            }
            catch (err) {
                error2 = err;
            }
            expect(error1).not.toBeUndefined();
            expect(error2).not.toBeUndefined();
        });

        it('should handle missing the base object when setting', () => {
            const success = store.set("$.missing.prop", "test");
            expect(success).toBeFalsy();
        });

        it('should handle a non-object base object when setting', () => {
            const success = store.set("$.user.name.prop", "test");
            expect(success).toBeFalsy();
        });

        it('should handle getting itself as a proxy when setting', () => {
            const user = store.get("$.user");
            const success = store.set("$.user", user);
            expect(success).toBeTruthy();
        });

        it("it shoud throw an error if we try to set the root to a non-object", () => {
            let error: any;
            try {
                store.set("$", "test");
            }
            catch (err) {
                error = err;
            }
            expect(error).not.toBeUndefined();
        });

        it('it should throw error when setting non-string prop names through the proxy', () => {
            const user = store.get("$.user");
            let error: any;
            try {
                user[Symbol("test")] = "";
            }
            catch (err) {
                error = err;
            }
            expect(error).not.toBeUndefined();
        });

        it('should handle getting paths without the leading $.', () => {
            const user = store.get("user");
            expect(user).toEqual(store.get("$.user"));
        });

        it('should handle setting paths without the leading $.', () => {
            store.set("user.name", "Jim Doe")
            expect(store.get("$.user.name")).toEqual("Jim Doe");
        });
    });
});

describe('Store - Circular References', () => {
    let store: ReturnType<typeof createStore>;

    beforeEach(() => {
        store = createStore();
    });

    it('should handle circular references in the state', () => {
        // Create an object with a circular reference
        const circularObject: any = {
            name: 'Circular Object',
        };
        circularObject.self = circularObject; // Circular reference

        // Set the circular object in the store
        const success = store.set('$.circular', circularObject);
        expect(success).toBe(true);

        // Retrieve the object and verify the circular reference
        const retrievedObject = store.get('$.circular');
        expect(retrievedObject).toBeDefined();
        expect(retrievedObject?.name).toBe('Circular Object');
        expect(retrievedObject.__isRefMatch(retrievedObject.self)).toBe(true); // Circular reference should be preserved

        // Modify a property in the circular reference and verify it propagates
        if (retrievedObject) {
            retrievedObject.name = 'Updated Circular Object';
        }
        expect(store.get('$.circular.name')).toBe('Updated Circular Object');
        expect(store.get('$.circular.self.name')).toBe('Updated Circular Object');
    });

    it('should not break when circular references are part of nested objects', () => {
        // Create a nested object with a circular reference
        const parentObject: any = {
            child: {
                name: 'Child Object',
            },
        };
        parentObject.child.parent = parentObject; // Circular reference

        // Set the nested object in the store
        const success = store.set('$.nested', parentObject);
        expect(success).toBe(true);

        // Retrieve the object and verify the circular reference
        const retrievedObject = store.get('$.nested');
        expect(retrievedObject).toBeDefined();
        expect(retrievedObject?.child.name).toBe('Child Object');
        expect(retrievedObject.__isRefMatch(retrievedObject?.child.parent)).toBe(true); // Circular reference should be preserved

        // Modify a property in the nested circular reference and verify it propagates
        if (retrievedObject) {
            retrievedObject.child.name = 'Updated Child Object';
        }
        expect(store.get('$.nested.child.name')).toBe('Updated Child Object');
        expect(store.get('$.nested.child.parent.child.name')).toBe('Updated Child Object');
    });

    it('should let a listener below a replaced object see the whole new value, once its merge is done', () => {
        // Arrange
        store = createStore<any>({ items: { a: 1 } });
        const seen: string[] = [];
        store.on(['$.items.$every'], () => seen.push(Object.keys(store.get('$.items')).join(',')));

        // Act
        store.set('$.items', { a: 1, b: 2, c: 3, d: 4 });

        // Assert
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.every((keys) => keys === 'a,b,c,d')).toBe(true);
    });
});
