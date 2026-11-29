export default class ProcessInput {
    /**
     * @param {import("./Ports.js").InPorts} ports - Component inports
     * @param {import("./ProcessContext.js").default} context - Processing context
     */
    constructor(ports: import("./Ports.js").InPorts, context: import("./ProcessContext.js").default);
    ports: import("./Ports.js").InPorts;
    context: import("./ProcessContext.js").default;
    nodeInstance: import("./Component.js").Component;
    ip: IP;
    port: import("./InPort.js").default;
    result: {
        [x: string]: any;
    };
    scope: string;
    activate(): void;
    /**
     * @param {...string} params - Port names to check for attachment
     * @returns {Array<number> | Array<Array<number>>}
     */
    attached(...params: string[]): Array<number> | Array<Array<number>>;
    /**
     * @typedef {string|Array<string|number>} GetArgument
     * @typedef {import("./InPort.js").HasValidationCallback} HasValidationCallback
     */
    /**
     * @typedef {GetArgument|HasValidationCallback} HasArgument
     */
    /**
     * @param {...(string | HasArgument | Array<string|number>)} params
     */
    has(...params: (import("./InPort.js").HasValidationCallback | (string | (string | number)[]))[]): boolean;
    /**
     * @param {...(string | Array<string|number>)} params - Port names to
     *   check for data packets; addressable access passes `(port, index)`
     *   pairs as arrays
     * @returns {boolean}
     */
    hasData(...params: (string | Array<string | number>)[]): boolean;
    /**
     * @param {...(string | HasArgument | Array<string|number>)} params - Port
     *   names to check for streams; addressable access passes `(port, index)`
     *   pairs as arrays
     * @returns {boolean}
     */
    hasStream(...params: (import("./InPort.js").HasValidationCallback | (string | (string | number)[]))[]): boolean;
    /**
     * @param {...GetArgument} params
     * @returns {void|IP|Array<IP|void>}
     */
    get(...params: (string | (string | number)[])[]): void | IP | Array<IP | void>;
    /**
     * @private
     * @param {string} port
     * @param {number} [idx]
     * @returns {IP|void}
     */
    private __getForForwarding;
    /**
     * @param {...GetArgument} params
     * @returns {any|Array<any>}
     */
    getData(...params: (string | (string | number)[])[]): any | Array<any>;
    /**
     * @param {...GetArgument} params
     * @returns {void|Array<IP>|Array<void|Array<IP>>}
     */
    getStream(...params: (string | (string | number)[])[]): void | Array<IP> | Array<void | Array<IP>>;
    /**
     * Collect the complete stream buffered for a forwarding inport,
     * consuming it including its brackets (issue #545). Bracket openings
     * and closings are mirrored into the bracket forwarding context so
     * that output forwarding keeps working.
     *
     * @private
     * @param {string} port
     * @param {number|null} [idx]
     * @returns {Array<IP>}
     */
    private __getStreamForForwarding;
    #private;
}
import IP from "./IP.js";
