/**
 * @callback ComponentFactory
 * @param {Object<string, any>} [metadata]
 * @returns {import("./Component.js").Component}
 */
/**
 * @typedef {Object} ModuleComponent
 * @property {ComponentFactory} getComponent
 */
/** @typedef {ModuleComponent | ComponentFactory | import("@noflo/graph").GraphModel } ComponentDefinition */
/**
 * @typedef {Object<string, ComponentDefinition>} ComponentList
 */
/**
 * @typedef {Object} ComponentSources
 * @property {string} name
 * @property {string} library
 * @property {string} code
 * @property {string} language
 * @property {string} [tests]
 */
/**
 * @typedef ComponentLoaderOptions
 * @property {ComponentRegistry} [registry] - Application-supplied component registry. The loader reads `list()` synchronously at construction and resolves names through `get`.
 */
/**
 * Application-supplied component registry (work documents #6 and #16).
 * Registries are assumed ready and populated at handoff: `list` is a
 * synchronous read of the catalog, `get` is the async lazy-resolution
 * path (for example importing an ESM URL in the browser).
 *
 * Registries backed by live systems (FBP protocol runtimes, IDE
 * sessions) may be EventTargets dispatching:
 *
 * - `change` (`detail: { name }`): a component implementation was
 *   updated or added. The loader refreshes its cache entry.
 * - `invalidate`: the whole catalog changed and needs re-reading.
 *
 * Static registries simply never dispatch.
 *
 * @typedef {Object} ComponentRegistry
 * @property {() => ComponentList} list - Provide the component catalog. Synchronous; entries win over manual registration on name conflicts when present at construction.
 * @property {(name: string) => Promise<ComponentDefinition|undefined>} [get] - Resolve a component implementation by name, including names not present in `list` (#593 dummy components).
 * @property {(packageId: string, name: string, source: string, language: string) => Promise<void>} [setSource] - Store component source. Registry concern only.
 * @property {(name: string) => Promise<ComponentSources>} [getSource] - Return stored source metadata for a component. Registry concern only.
 */
export class ComponentLoader {
    /**
     * Create a component loader. When an application registry is supplied, its
     * catalog is read synchronously at construction and the loader subscribes
     * to its `change` and `invalidate` events (if any) to keep the cache in
     * sync.
     *
     * @param {ComponentLoaderOptions} [options]
     */
    constructor(options?: ComponentLoaderOptions);
    /**
     * Loader configuration
     * @type {ComponentLoaderOptions}
     */
    options: ComponentLoaderOptions;
    /**
     * Application-supplied registry
     * @type {ComponentRegistry|null}
     */
    registry: ComponentRegistry | null;
    /**
     * Component catalog, keyed by full component name
     * @type {ComponentList|null}
     */
    components: ComponentList | null;
    /**
     * Icon names declared per library prefix
     * @type {Object<string, string>}
     */
    libraryIcons: {
        [x: string]: string;
    };
    /**
     * Get the library prefix for a given module name. This is mostly used for
     * generating valid names for namespaced NPM modules, as well as for
     * convenience renaming all `noflo-` prefixed modules with just their base
     * name.
     *
     * Examples:
     *
     * - `my-project` becomes `my-project`
     * - `@foo/my-project` becomes `my-project`
     * - `noflo-core` becomes `core`
     *
     * @param {string} name
     * @returns {string}
     */
    getModulePrefix(name: string): string;
    /**
     * Get the list of all available components. The catalog is already
     * populated at construction, so the returned Promise resolves
     * immediately.
     *
     * @returns {Promise<ComponentList>} Promise resolving to list of loaded components
     */
    listComponents(): Promise<ComponentList>;
    /**
     * Load an instance of a specific component. If the registered component is
     * a graph model or FBP JSON definition, it will be loaded as an instance of
     * the NoFlo subgraph component.
     *
     * @param {string} name - Component name
     * @param {Object<string, any>} [meta] - Node metadata
     * @returns {Promise<import("./Component.js").Component>}
     */
    load(name: string, meta?: {
        [x: string]: any;
    }): Promise<import("./Component.js").Component>;
    /**
     * Creates an instance of a component.
     * @param {string} name
     * @param {ComponentDefinition} component
     * @param {Object<string, any>} [metadata]
     * @returns {Promise<import("./Component.js").Component>}
     */
    createComponent(name: string, component: ComponentDefinition, metadata?: {
        [x: string]: any;
    }): Promise<import("./Component.js").Component>;
    /**
     * Check whether a given value is a graph definition: a live graph model,
     * an FBP JSON object with a `nodes` array, or a `.json`/`.fbp` file path.
     *
     * @param {import("@noflo/graph").GraphModel|object|string} cPath
     * @returns {boolean}
     */
    isGraph(cPath: import("@noflo/graph").GraphModel | object | string): boolean;
    /**
     * Load a graph definition as an instance of the subgraph component.
     *
     * @protected
     * @param {string} name
     * @param {import("@noflo/graph").GraphModel} component
     * @param {Object<string, any>} [metadata]
     * @returns {Promise<Subgraph>}
     */
    protected loadGraph(name: string, component: import("@noflo/graph").GraphModel, metadata?: {
        [x: string]: any;
    }): Promise<Subgraph>;
    /**
     * Determine an icon for a loaded component based on the module it comes
     * from, or use a fallback icon separately for subgraphs and elementary
     * components. Does nothing when the component already carries an icon.
     *
     * @param {string} name - Component name to derive the library icon from
     * @param {import("./Component.js").Component} instance
     */
    setIcon(name: string, instance: import("./Component.js").Component): void;
    /**
     * Get the icon name registered for a library prefix, if any.
     *
     * @param {string} prefix
     * @returns {string|null}
     */
    getLibraryIcon(prefix: string): string | null;
    /**
     * Register an icon name for a library prefix, used when instantiating
     * components from that library.
     *
     * @param {string} prefix
     * @param {string} icon
     */
    setLibraryIcon(prefix: string, icon: string): void;
    /**
     * Build the full component name for a component inside a library,
     * normalizing the library prefix via the module prefix rules. A component
     * registered without a package id keeps its bare name.
     *
     * @param {string} packageId
     * @param {string} name
     * @returns {string}
     */
    normalizeName(packageId: string, name: string): string;
    /**
     * Register a NoFlo Component constructor or factory method as a component
     * available for loading, in addition to the components provided by the
     * registry.
     *
     * @param {string} packageId
     * @param {string} name
     * @param {ComponentDefinition} cPath
     * @returns {Promise<void>}
     */
    registerComponent(packageId: string, name: string, cPath: ComponentDefinition): Promise<void>;
    /**
     * Register a graph model as a loadable component.
     *
     * @param {string} packageId
     * @param {string} name
     * @param {import("@noflo/graph").GraphModel} gPath
     * @returns {Promise<void>}
     */
    registerGraph(packageId: string, name: string, gPath: import("@noflo/graph").GraphModel): Promise<void>;
}
export type ComponentFactory = (metadata?: {
    [x: string]: any;
}) => import("./Component.js").Component;
export type ModuleComponent = {
    getComponent: ComponentFactory;
};
export type ComponentDefinition = ModuleComponent | ComponentFactory | import("@noflo/graph").GraphModel;
export type ComponentList = {
    [x: string]: ComponentDefinition;
};
export type ComponentSources = {
    name: string;
    library: string;
    code: string;
    language: string;
    tests?: string;
};
export type ComponentLoaderOptions = {
    /**
     * - Application-supplied component registry. The loader reads `list()` synchronously at construction and resolves names through `get`.
     */
    registry?: ComponentRegistry;
};
/**
 * Application-supplied component registry (work documents #6 and #16).
 * Registries are assumed ready and populated at handoff: `list` is a
 * synchronous read of the catalog, `get` is the async lazy-resolution
 * path (for example importing an ESM URL in the browser).
 *
 * Registries backed by live systems (FBP protocol runtimes, IDE
 * sessions) may be EventTargets dispatching:
 *
 * - `change` (`detail: { name }`): a component implementation was
 *   updated or added. The loader refreshes its cache entry.
 * - `invalidate`: the whole catalog changed and needs re-reading.
 *
 * Static registries simply never dispatch.
 */
export type ComponentRegistry = {
    /**
     * - Provide the component catalog. Synchronous; entries win over manual registration on name conflicts when present at construction.
     */
    list: () => ComponentList;
    /**
     * - Resolve a component implementation by name, including names not present in `list` (#593 dummy components).
     */
    get?: (name: string) => Promise<ComponentDefinition | undefined>;
    /**
     * - Store component source. Registry concern only.
     */
    setSource?: (packageId: string, name: string, source: string, language: string) => Promise<void>;
    /**
     * - Return stored source metadata for a component. Registry concern only.
     */
    getSource?: (name: string) => Promise<ComponentSources>;
};
import { Subgraph } from "../components/Subgraph.js";
