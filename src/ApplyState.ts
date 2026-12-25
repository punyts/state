import { isReported, report } from "@punyts/core";
import { getRawType, ProxyObject } from "./Types.js";

/**
 * Recursively applys the properties from source to target ONLY IF the target does not have the property
 * @param target
 * @param source
 */
export const applyToStateIf = <T extends object>(
    target: T,
    source: any
): void => {
    if (isReported("state.apply")) {
        report("state.apply", "Applying to %s where missing", [(target as any)?.__path ?? "<unproxied>"]);
    }
    return apply(target, source);
};

/**
 * Recursively applys the properties from source to target
 * @param target
 * @param source
 * @param path
 * @param visited
 */
export const applyToState = <T extends object>(
    target: T,
    source: any
): void => {
    if (isReported("state.apply")) {
        report("state.apply", "Applying to %s", [(target as any)?.__path ?? "<unproxied>"]);
    }
    return apply(target, source, true);
}

/**
 * Recursively applys the properties from source to target and removes any properties on target that aren't on source
 * @param target
 * @param source
 * @returns
 */
export const replaceState = <T extends object>(
    target: T,
    source: any
): void => {
    if (isReported("state.apply")) {
        report("state.apply", "Replacing %s", [(target as any)?.__path ?? "<unproxied>"]);
    }
    return apply(target, source, true, true);
}

/**
 * Whether replacing target's keys with source's leaves them in source's order: the keys target keeps stay where they
 * are and the ones it lacks are added at the end, so a source that orders them otherwise (a child moved, a key
 * inserted before others) has its keys ordered again (`orderLike`). Arrays keep their order by index
 * @param target
 * @param source
 */
export const keepsOrder = (target: object, source: object): boolean => {
    if (Array.isArray(target) || Array.isArray(source)) {
        return true;
    }
    const wanted = Object.keys(source);
    const kept = Object.keys(target).filter((key) => Object.prototype.hasOwnProperty.call(source, key));
    const added = wanted.filter((key) => !Object.prototype.hasOwnProperty.call(target, key));
    return kept.concat(added).every((key, index) => key === wanted[index]);
};

/**
 * Puts the keys of each object in target, at every depth, in the order source gives them, without changing a value:
 * a merge that replaced target's values keeps their old order. Target is the raw state, so no change is emitted; arrays
 * keep their order by index. A proxy is unwrapped first (`raw`): its delete trap would emit a change and could refuse
 * @param target
 * @param source
 * @param raw
 */
export const orderLike = (target: object, source: object, raw: (value: object) => object = (value) => value): void => {
    const record = raw(target) as Record<string, unknown>;
    if (Array.isArray(record) !== Array.isArray(source)) {
        return;
    }
    if (!Array.isArray(record) && !keepsOrder(record, source)) {
        for (const key of Object.keys(source)) {
            if (Object.prototype.hasOwnProperty.call(record, key)) {
                const value = record[key];
                delete record[key];
                record[key] = value;
            }
        }
    }
    for (const [key, inner] of Object.entries(source)) {
        const held = record[key];
        if (held !== inner && typeof held === "object" && held !== null && typeof inner === "object" && inner !== null) {
            orderLike(held, inner, raw);
        }
    }
};

/**
 * Recursively applys the properties from source to target and only overwrites existing properties if overwrite=true
 * @param target
 * @param source
 * @param overwrite
 * @param path
 * @param visited
 * @returns
 */
const apply = <T extends object>(
    target: T,
    source: any,
    overwrite: boolean = false,
    remove: boolean = false,
    path: string = "$",
    visited: WeakSet<object> = new WeakSet()
) => {
    const targetIsObject = ["object", "array"].includes(
        getRawType(target)
    );
    const sourceIsObject = ["object", "array"].includes(
        getRawType(source)
    );

    //we need to have a generic object or array for both the target and source to proceed
    if (!targetIsObject || !sourceIsObject) {
        return;
    }

    //see if these objects are the same
    if (target === source) { //explicitly
        return;
    }
    const targetProxy = (target as ProxyObject);
    if (targetProxy.__isProxy && targetProxy.__isRefMatch(source)) { //through the proxy
        return;
    }

    // Prevent circular references by checking if the object has already been visited
    if (visited.has(source)) {
        return;
    }
    visited.add(source);

    Object.keys(source).forEach((key) => {
        const childPath = `${path}.${key}`;
        const sourceValue = (source as any)[key];

        //set the property on the target if it does not exist
        if (!target.hasOwnProperty(key)) {
            target[key as keyof T] = sourceValue;
            return;
        }

        const targetValue = target[key as keyof T] as ProxyObject;

        const targetType = getRawType(targetValue);
        const sourceType = getRawType(sourceValue);

        //overwrite the target if the source is not the same type
        if (sourceType !== targetType) {
            if (overwrite) {
                target[key as keyof T] = sourceValue;
            }
            return;
        }

        //the target and source values must be a generic object or array (skip things like elements)
        if (["object", "array"].includes(targetType) && ["object", "array"].includes(sourceType)) {
            apply(
                targetValue as object,
                sourceValue as object,
                overwrite,
                remove,
                childPath,
                visited
            );
        }
        else if (sourceValue !== targetValue) {
            if (overwrite || !Object.prototype.hasOwnProperty.call(target, key)) {
                target[key as keyof T] = sourceValue;
            }
        }
    });

    //if we are removing then we need to clear out any props not on the source
    if (remove) {
        const keys = Object.keys(target);
        //remove extra array indexes from the end, so each splice doesn't shift the indexes still to be removed
        if (Array.isArray(target)) {
            keys.reverse();
        }
        keys.forEach((key: string) => {
            if (!source.hasOwnProperty(key) && target.hasOwnProperty(key)) {
                if (Array.isArray(target)) {
                    target.splice(parseInt(key), 1);
                }
                else {
                    delete target[key as keyof T];
                }
            }
        });
    }
}