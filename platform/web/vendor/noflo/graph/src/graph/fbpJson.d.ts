/**
 * Import an FBP JSON document into a new graph model.
 *
 * @param {any} json - Parsed FBP JSON document
 * @returns {GraphModel}
 */
export function importFbpJson(json: any): GraphModel;
/**
 * Export a graph model as an FBP JSON document. Graph-level metadata is
 * always written; node and edge collections are always present; empty
 * port, group, and IIP collections are omitted.
 *
 * @param {GraphModel} model
 * @returns {Object<string, any>}
 */
export function exportFbpJson(model: GraphModel): {
    [x: string]: any;
};
export type GraphExport = import("./entities.js").GraphExport;
export type GraphModelOptions = import("./GraphModel.js").GraphModelOptions;
import { GraphModel } from "./GraphModel.js";
