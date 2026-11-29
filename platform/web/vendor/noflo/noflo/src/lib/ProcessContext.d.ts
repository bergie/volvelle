export default class ProcessContext {
    /**
     * @param {import("./IP.js").default} ip - IP for this processing context
     * @param {import("./Component.js").Component} nodeInstance - Component being run
     * @param {import("./InPort.js").default} port - InPort that triggered this context
     * @param {Object<string, any>} result
     */
    constructor(ip: import("./IP.js").default, nodeInstance: import("./Component.js").Component, port: import("./InPort.js").default, result: {
        [x: string]: any;
    });
    ip: import("./IP.js").default;
    nodeInstance: import("./Component.js").Component;
    port: import("./InPort.js").default;
    result: {
        [x: string]: any;
    };
    scope: string;
    activated: boolean;
    deactivated: boolean;
    consumed: number;
    sentOutput: boolean;
    activate(): void;
    deactivate(): void;
}
