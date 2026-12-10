"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.blockDependencyIds = void 0;
/**
 * Every block a block waits for: its data inputs, its order-only dependencies and the blocks
 * that give its parameters.
 */
function blockDependencyIds(block) {
    var _a, _b;
    return [
        ...block.inputBlockIds,
        ...((_a = block.orderBlockIds) !== null && _a !== void 0 ? _a : []),
        ...Object.values((_b = block.parameterBlockIds) !== null && _b !== void 0 ? _b : {}),
    ];
}
exports.blockDependencyIds = blockDependencyIds;
//# sourceMappingURL=IWorkflowBlock.js.map