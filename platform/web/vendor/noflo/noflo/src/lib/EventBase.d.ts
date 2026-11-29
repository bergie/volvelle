/**
 * Apply the EventTarget support layer to an `EventTarget`-derived base
 * class.
 *
 * @param {any} Base
 */
export function EventTargetMixin(Base: any): {
    new (): {
        [x: string]: any;
        /**
         * Track listener registrations, so `listeners()` can answer the
         * "is anyone listening" question EventTarget can't, and so
         * `dispatchLifecycleEvent` can invoke listeners synchronously.
         *
         * @param {string} type
         * @param {Function} listener
         * @param {any} [options]
         */
        addEventListener(type: string, listener: Function, options?: any): void;
        /**
         * @param {string} type
         * @param {Function} listener
         * @param {any} [options]
         */
        removeEventListener(type: string, listener: Function, options?: any): void;
        /**
         * Listeners registered for an event type. The count is the contractual
         * part (the engine's error escalation checks it); the array is provided
         * for introspection.
         *
         * @param {string} type
         * @returns {Function[]}
         */
        listeners(type: string): Function[];
        /**
         * Remove registrations for one event type, or for all types when no
         * type is given. `EventTarget` cannot enumerate listeners, so the
         * registry provides the removal path.
         *
         * @param {string} [type]
         * @returns {this}
         */
        removeAllListeners(type?: string): this;
        /**
         * Internal, clean-room dispatch used by engine code paths. Invokes the
         * registered listeners synchronously, in registration order, letting
         * listener exceptions propagate to the caller (matching the
         * synchronous propagation NoFlo's error escalation relies on).
         *
         * @param {string} type
         * @param {any} [detail]
         * @returns {boolean}
         */
        dispatchLifecycleEvent(type: string, detail?: any): boolean;
    };
    [x: string]: any;
};
/** Ready-made EventTarget base for classes that have no other base class. */
export const EventBase: {
    new (): {
        [x: string]: any;
        /**
         * Track listener registrations, so `listeners()` can answer the
         * "is anyone listening" question EventTarget can't, and so
         * `dispatchLifecycleEvent` can invoke listeners synchronously.
         *
         * @param {string} type
         * @param {Function} listener
         * @param {any} [options]
         */
        addEventListener(type: string, listener: Function, options?: any): void;
        /**
         * @param {string} type
         * @param {Function} listener
         * @param {any} [options]
         */
        removeEventListener(type: string, listener: Function, options?: any): void;
        /**
         * Listeners registered for an event type. The count is the contractual
         * part (the engine's error escalation checks it); the array is provided
         * for introspection.
         *
         * @param {string} type
         * @returns {Function[]}
         */
        listeners(type: string): Function[];
        /**
         * Remove registrations for one event type, or for all types when no
         * type is given. `EventTarget` cannot enumerate listeners, so the
         * registry provides the removal path.
         *
         * @param {string} [type]
         * @returns {this}
         */
        removeAllListeners(type?: string): this;
        /**
         * Internal, clean-room dispatch used by engine code paths. Invokes the
         * registered listeners synchronously, in registration order, letting
         * listener exceptions propagate to the caller (matching the
         * synchronous propagation NoFlo's error escalation relies on).
         *
         * @param {string} type
         * @param {any} [detail]
         * @returns {boolean}
         */
        dispatchLifecycleEvent(type: string, detail?: any): boolean;
    };
    [x: string]: any;
};
/**
 * CustomEvent fallback for runtimes predating the global constructor.
 */
export type DetailEvent = Event & {
    detail: any;
};
/**
 * Per-instance listener registry.
 */
export type ListenerRegistry = {
    /**
     * - event type → registrations in order
     */
    active: Map<string, {
        listener: Function;
        once: boolean;
    }[]>;
};
