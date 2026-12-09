"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const SingletonTimeSeries_1 = require("./SingletonTimeSeries");
const AnalyticTwilioManagerService_1 = __importDefault(require("./AnalyticTwilioManagerService"));
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const InputDataEndpoint_1 = require("../models/InputData/InputDataModel/InputDataEndpoint");
const spinal_model_bmsnetwork_1 = require("spinal-model-bmsnetwork");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const utils_1 = require("./utils");
const CONSTANTS = __importStar(require("../constants"));
const spinal_service_ticket_1 = require("spinal-service-ticket");
class AnalyticOutputManagerService {
    constructor(analyticNodeManagerService, analyticInputManagerService) {
        this.analyticNodeManagerService = analyticNodeManagerService;
        this.analyticInputManagerService = analyticInputManagerService;
        this.spinalServiceTimeseries = SingletonTimeSeries_1.SingletonServiceTimeseries.getInstance();
    }
    initTwilioManagerService(twilioCredentials) {
        if (!twilioCredentials ||
            !twilioCredentials.accountSid ||
            !twilioCredentials.authToken ||
            !twilioCredentials.fromNumber) {
            return;
        }
        console.log('Creating twilio manager service instance...');
        this.analyticTwilioManagerService = new AnalyticTwilioManagerService_1.default(twilioCredentials.accountSid, twilioCredentials.authToken, twilioCredentials.fromNumber);
    }
    /**
     * Handles the result of an algorithm that creates a ticket or an alarm.
     *
     * @private
     * @param {*} result
     * @param {string} analyticId
     * @param {SpinalNodeRef} configNode
     * @param {SpinalNodeRef} followedEntityNode
     * @param {*} params
     * @param {string} ticketType
     * @return {*}  {Promise<void>}
     * @memberof AnalyticService
     */
    async handleTicketResult(result, analyticId, configAttributes, followedEntityNode, ticketType // Alarm or Ticket
    ) {
        if (result == false)
            return {
                success: true,
                error: '',
                resultValue: result,
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.TICKET,
            };
        const outputNode = await this.analyticNodeManagerService.getOutputsNode(analyticId);
        if (!outputNode)
            return { success: false, error: ' Output Node not found' };
        const analyticContextId = this.analyticNodeManagerService.getContextIdOfAnalytic(analyticId);
        if (!analyticContextId)
            return { success: false, error: ' Analytic context id not found' };
        const ticketInfo = {
            name: `${configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME]} : ${followedEntityNode.name.get()}`,
        };
        this.addTicketAlarm(ticketInfo, configAttributes, analyticContextId, outputNode.id.get(), followedEntityNode.id.get(), ticketType);
        return {
            success: true,
            error: '',
            resultValue: result,
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.TICKET,
        };
    }
    /**
     * Handles the result of an algorithm that modifies a control point.
     *
     * @private
     * @param {*} result
     * @param {SpinalNodeRef} followedEntityNode
     * @param {*} params
     * @return {*}  {Promise<void>}
     * @memberof AnalyticService
     */
    async handleControlEndpointResult(result, followedEntityNode, configAttributes, referenceEpochTime) {
        const controlEndpointNode = await this.analyticInputManagerService.findEndpoint(followedEntityNode.id.get(), configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME], 0, true, [], CONSTANTS.CONTROL_ENDPOINT_RELATIONS, CONSTANTS.ENDPOINT_NODE_TYPE);
        if (!controlEndpointNode)
            return { success: false, error: ' Control endpoint node not found' };
        if (configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_MODIFY_ATTR_INSTEAD]) {
            const cpRealNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(controlEndpointNode.id.get());
            const attributes = await spinal_env_viewer_plugin_documentation_service_1.attributeService.getAllAttributes(cpRealNode);
            const attributeToUpdate = attributes.find(attr => attr.label.get() === configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_MODIFY_ATTR_INSTEAD]);
            if (!attributeToUpdate) {
                return { success: false, error: `Attribute ${configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_MODIFY_ATTR_INSTEAD]} not found` };
            }
            attributeToUpdate.value.set(result);
            cpRealNode.info.directModificationDate.set(Date.now());
            return {
                success: true,
                resultValue: result,
                error: '',
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.CONTROL_ENDPOINT,
            };
        }
        const controlEndpoint = await controlEndpointNode.element.load();
        controlEndpoint.currentValue.set(result);
        const bool = await this.spinalServiceTimeseries.insertFromEndpoint(controlEndpointNode.id.get(), result, referenceEpochTime);
        if (!bool)
            throw new Error('Failed to insert data in timeseries');
        (0, utils_1.logMessage)(`CP ${controlEndpointNode.name.get()} updated with value : ${result} on ${followedEntityNode.name.get()} at ${referenceEpochTime}`);
        //console.log(`CP ${controlEndpointNode.name.get()} updated with value : , ${result},  on , ${followedEntityNode.name.get()}`)
        return {
            success: true,
            resultValue: result,
            error: '',
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.CONTROL_ENDPOINT,
        };
    }
    /**
     * Handles the result of an algorithm that modifies an Endpoint.
     *
     * @private
     * @param {*} result
     * @param {SpinalNodeRef} followedEntityNode
     * @param {*} params
     * @return {*}  {Promise<void>}
     * @memberof AnalyticService
     */
    async handleEndpointResult(result, followedEntityNode, configAttributes, referenceEpochTime) {
        let endpointNode = await this.analyticInputManagerService.findEndpoint(followedEntityNode.id.get(), configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME], 0, true, [], CONSTANTS.ENDPOINT_RELATIONS, CONSTANTS.ENDPOINT_NODE_TYPE);
        if (!endpointNode &&
            !configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_CREATE_ENDPOINT_IF_NOT_EXIST])
            return { success: false, error: 'Endpoint node not found' };
        if (!endpointNode) {
            endpointNode = await this.createEndpoint(referenceEpochTime, followedEntityNode.id.get(), configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME], result, configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_ENDPOINT_PARAMETERS][CONSTANTS.ATTRIBUTE_CREATE_ENDPOINT_UNIT], configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_ENDPOINT_PARAMETERS][CONSTANTS.ATTRIBUTE_CREATE_ENDPOINT_MAX_DAYS]);
            if (!endpointNode)
                return { success: false, error: 'Failed endpoint creation' };
        }
        if (configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_MODIFY_ATTR_INSTEAD]) {
            const cpRealNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(endpointNode.id.get());
            const attributeName = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_MODIFY_ATTR_INSTEAD];
            await spinal_env_viewer_plugin_documentation_service_1.attributeService.createOrUpdateAttrsAndCategories(cpRealNode, 'default', {
                [attributeName]: result
            });
            cpRealNode.info.directModificationDate.set(Date.now());
            return {
                success: true,
                resultValue: result,
                error: '',
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.ENDPOINT,
            };
        }
        const endpoint = await endpointNode.element.load();
        endpoint.currentValue.set(result);
        const bool = await this.spinalServiceTimeseries.insertFromEndpoint(endpointNode.id.get(), result, referenceEpochTime);
        if (!bool)
            return { success: false, error: 'Failed to insert data in timeseries' };
        (0, utils_1.logMessage)(`EP ${endpointNode.name.get()} updated with value : ${result} on ${followedEntityNode.name.get()} at ${referenceEpochTime}`);
        return {
            success: true,
            resultValue: result,
            error: '',
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.ENDPOINT,
        };
    }
    /**
     * Handles the result of an algorithm that creates or modifies an attribute.
     *
     * @private
     * @param {*} result
     * @param {SpinalNodeRef} followedEntityNode
     * @param {*} params
     * @return {*}  {Promise<void>}
     * @memberof AnalyticService
     */
    async handleAttributeResult(result, followedEntityNode, configAttributes) {
        const categoryName = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_CATEGORY_NAME];
        if (!categoryName)
            return { success: false, error: 'Category name is required' };
        const shouldCreateAttributeIfNotExist = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_CREATE_ATTRIBUTE_IF_NOT_EXIST];
        const attributeNode = await this.analyticInputManagerService.findAttribute(followedEntityNode.id.get(), categoryName, configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME], 0, true, []);
        if (attributeNode == -1) {
            if (!shouldCreateAttributeIfNotExist) {
                return { success: false, error: 'Attribute node not found' };
            }
            const realNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(followedEntityNode.id.get());
            await spinal_env_viewer_plugin_documentation_service_1.attributeService.addAttributeByCategoryName(realNode, categoryName, configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME], result);
        }
        else {
            attributeNode.value.set(result);
        }
        return {
            success: true,
            resultValue: result,
            error: '',
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.ATTRIBUTE_CREATE_OR_MOD,
        };
    }
    /**
     * Handles the result of an algorithm that sends an SMS.
     *
     * @private
     * @param {*} result
     * @param {SpinalNodeRef} configNode
     * @param {SpinalNodeRef} followedEntityNode
     * @return {*}  {Promise<void>}
     * @memberof AnalyticService
     */
    async handleSMSResult(result, analyticId, configAttributes, followedEntityNode) {
        if (!this.analyticTwilioManagerService)
            return { success: false, error: 'Twilio parameters not found' };
        if (result == false)
            return {
                success: true,
                resultValue: result,
                error: '',
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.SMS,
            };
        console.log('SMS result');
        const twilioParams = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_TWILIO_PARAMETERS];
        const toNumber = twilioParams[CONSTANTS.ATTRIBUTE_PHONE_NUMBER];
        let message = twilioParams[CONSTANTS.ATTRIBUTE_PHONE_MESSAGE];
        const variables = message.match(/[^{}]+(?=\})/g);
        if (variables) {
            for (const variable of variables) {
                const value = await this.analyticInputManagerService.getFormattedInputDataByIndex(analyticId, followedEntityNode, variable);
                message = message.replace(`{${variable}}`, '' + value);
            }
        }
        const entityName = followedEntityNode.name
            .get()
            .replace(/[0-9]/g, '*');
        const axiosResult = await this.analyticTwilioManagerService.sendMessage(message, toNumber, entityName);
        console.log({ status: axiosResult.status, data: axiosResult.data });
        return {
            success: true,
            resultValue: result,
            error: '',
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.SMS,
        };
    }
    async handleGChatMessageResult(result, analyticId, configAttributes, followedEntityNode) {
        console.log('Handling Google chat message result');
        if (result == false)
            return {
                success: true,
                resultValue: result,
                error: '',
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE,
            };
        const analyticParams = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_ANALYTIC_PARAMETERS];
        const gChatParams = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_GCHAT_PARAMETERS];
        const spaceName = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_SPACE];
        let message = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_MESSAGE];
        const analyticDescription = analyticParams[CONSTANTS.ATTRIBUTE_ANALYTIC_DESCRIPTION];
        const variables = message.match(/[^{}]+(?=\})/g);
        if (variables) {
            for (const variable of variables) {
                const value = await this.analyticInputManagerService.getFormattedInputDataByIndex(analyticId, followedEntityNode, variable);
                message = message.replace(`{${variable}}`, '' + value);
            }
        }
        const resultInfo = {
            success: true,
            resultValue: result,
            error: '',
            spaceName: spaceName,
            message: 'The following message has been triggered by an analytic.\n ' +
                '\nAnalysis on item : ' +
                followedEntityNode.name.get() +
                '\nDescription : ' +
                analyticDescription +
                '\nMessage : ' +
                message,
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE,
        };
        return resultInfo;
    }
    async handleGChatOrganCardResult(result, analyticId, configAttributes, followedEntityNode) {
        var _a, _b;
        console.log('Handling Google chat organ message result');
        if (result == false)
            return {
                success: true,
                resultValue: result,
                error: '',
                resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE,
            };
        const gChatParams = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_GCHAT_PARAMETERS];
        const spaceName = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_SPACE];
        let message = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_MESSAGE];
        const variables = message.match(/[^{}]+(?=\})/g);
        if (variables) {
            for (const variable of variables) {
                const value = await this.analyticInputManagerService.getFormattedInputDataByIndex(analyticId, followedEntityNode, variable);
                message = message.replace(`{${variable}}`, '' + value);
            }
        }
        const lastPing = await this.analyticInputManagerService.findEndpoint(followedEntityNode.id.get(), 'last_ping', 0, true, [], CONSTANTS.ENDPOINT_RELATIONS, CONSTANTS.ENDPOINT_NODE_TYPE);
        if (!lastPing)
            return {
                success: false,
                error: 'endpoint lastPing not found on organ node',
            };
        const organ_attributes = await this.analyticNodeManagerService.getAllCategoriesAndAttributesFromNode(followedEntityNode.id.get());
        const ipAddress = organ_attributes['info']['ip_adress'] || "Couldn't find the ip address";
        const lastPingValue = await this.analyticInputManagerService.getValueModelFromEntry(lastPing);
        const lastPingDate = new Date(lastPingValue.get()).toString();
        const parents = await spinal_env_viewer_graph_service_1.SpinalGraphService.getParents(followedEntityNode.id.get(), 'HasOrgan');
        let platformName = "";
        let contact_email = "";
        for (const parent of parents) {
            if (parent.id.get() == ((_a = followedEntityNode.platformId) === null || _a === void 0 ? void 0 : _a.get())) {
                const platform_attributes = await this.analyticNodeManagerService.getAllCategoriesAndAttributesFromNode(parent.id.get());
                platformName = platform_attributes['info']['name'] || "Couldn't find the platform name";
                contact_email = platform_attributes['info']['contact_email'] || "Couldn't find the contact email";
            }
        }
        const resultInfo = {
            success: true,
            resultValue: result,
            error: '',
            spaceName: spaceName,
            message: 'The following message has been triggered by an analytic.\n ' +
                '\nMessage : ' +
                message + '\n' +
                '\n Platform name : ' + platformName +
                '\n Organ name : ' + followedEntityNode.name.get() +
                '\n Organ type : ' + ((_b = followedEntityNode.organType) === null || _b === void 0 ? void 0 : _b.get()) +
                '\n Contact email : ' + contact_email +
                '\n Ip Address : ' + ipAddress +
                '\n Last ping date : ' + lastPingDate,
            resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE,
        };
        return resultInfo;
    }
    /*public async handleGChatOrganCardResult(
      result: any,
      analyticId: string,
      configAttributes: any,
      followedEntityNode: SpinalNodeRef
    ): Promise<IResult> {
      console.log('Handling Google chat organ card result');
  
      if (result == false)
        return {
          success: true,
          resultValue: result,
          error: '',
          resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE,
        };
  
      const analyticParams =
        configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_ANALYTIC_PARAMETERS];
      const resultParams =
        configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS];
      const gChatParams =
        configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_GCHAT_PARAMETERS];
  
      const title = resultParams[CONSTANTS.ATTRIBUTE_RESULT_NAME];
      const spaceName: string = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_SPACE];
      let message: string = gChatParams[CONSTANTS.ATTRIBUTE_GCHAT_MESSAGE];
      const variables = message.match(/[^{}]+(?=\})/g);
      if (variables) {
        for (const variable of variables) {
          const value =
            await this.analyticInputManagerService.getFormattedInputDataByIndex(
              analyticId,
              followedEntityNode,
              variable
            );
          message = message.replace(`{${variable}}`, '' + value);
        }
      }
      const analyticDescription: string =
        analyticParams[CONSTANTS.ATTRIBUTE_ANALYTIC_DESCRIPTION];
  
      const lastPing = await this.analyticInputManagerService.findEndpoint(
        followedEntityNode.id.get(),
        'last_ping',
        0,
        true,
        [],
        CONSTANTS.ENDPOINT_RELATIONS,
        CONSTANTS.ENDPOINT_NODE_TYPE
      );
      if (!lastPing)
        return {
          success: false,
          error: 'endpoint lastPing not found on organ node',
        };
      const lastPingValue =
        await this.analyticInputManagerService.getValueModelFromEntry(lastPing);
      const lastPingDate = new Date(lastPingValue.get()).toString();
      const parents = await SpinalGraphService.getParents(
        followedEntityNode.id.get(),
        'HasOrgan'
      );
      let platformName = "Couldn't find the platform name";
      let ipAddress = "Couldn't find the ip adress";
      for (const parent of parents) {
        if (parent.id.get() == followedEntityNode.platformId?.get()) {
          platformName = parent.name?.get();
          ipAddress = parent.ipAdress?.get();
        }
      }
      const card: IGChatCard = {
        header: {
          title: title,
          subtitle: new Date().toLocaleDateString(),
        },
        sections: [
          {
            header: 'Analytic details',
            widgets: [
              {
                keyValue: {
                  topLabel: 'Analytic description',
                  content: analyticDescription,
                },
              },
              {
                keyValue: {
                  topLabel: 'Message',
                  content: message,
                },
              },
            ],
          },
          {
            header: 'Organ details',
            widgets: [
              {
                keyValue: {
                  topLabel: 'Organ name',
                  content: followedEntityNode.name.get(),
                },
              },
              {
                keyValue: {
                  topLabel: 'Organ type',
                  content: followedEntityNode.organType?.get(),
                },
              },
              {
                keyValue: {
                  topLabel: 'Last ping',
                  content: lastPingDate,
                },
              },
            ],
          },
          {
            header: 'Platform details',
            widgets: [
              {
                keyValue: {
                  topLabel: 'Platform name',
                  content: platformName,
                },
              },
              {
                keyValue: {
                  topLabel: 'Platform id',
                  content: followedEntityNode.platformId?.get(),
                },
              },
              {
                keyValue: {
                  topLabel: 'Ip Address',
                  content: ipAddress,
                },
              },
            ],
          },
        ],
      };
      const resultInfo: IGChatOrganCardResult = {
        success: true,
        resultValue: result,
        error: '',
        spaceName: spaceName,
        resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_ORGAN_CARD,
        card: card,
      };
      return resultInfo;
    }*/
    /**
     * Applies the result of an algorithm.
     *
     * @param {*} result The result of the algorithm used.
     * @param {string} analyticId The ID of the analytic.
     * @param {SpinalNodeRef} configNode The SpinalNodeRef of the configuration of the analytic.
     * @param {SpinalNodeRef} followedEntityNode The SpinalNodeRef of the entity.
     * @return {*}
     * @memberof AnalyticService
     */
    async applyResult(result, analyticId, configAttributes, followedEntityNode, referenceEpochTime = Date.now()) {
        if (result === undefined)
            return { success: false, error: 'Result is undefined' };
        //const params = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS];
        switch (configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_TYPE]) {
            case CONSTANTS.ANALYTIC_RESULT_TYPE.TICKET:
                await this.handleTicketResult(result, analyticId, configAttributes, followedEntityNode, 'Ticket');
                return {
                    success: true,
                    resultValue: result,
                    error: '',
                    resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.TICKET,
                };
            case CONSTANTS.ANALYTIC_RESULT_TYPE.CONTROL_ENDPOINT:
                await this.handleControlEndpointResult(result, followedEntityNode, configAttributes, referenceEpochTime);
                return {
                    success: true,
                    resultValue: result,
                    error: '',
                    resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.CONTROL_ENDPOINT,
                };
            case CONSTANTS.ANALYTIC_RESULT_TYPE.ENDPOINT:
                await this.handleEndpointResult(result, followedEntityNode, configAttributes, referenceEpochTime);
                return {
                    success: true,
                    resultValue: result,
                    error: '',
                    resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.ENDPOINT,
                };
            case CONSTANTS.ANALYTIC_RESULT_TYPE.ALARM:
                return await this.handleTicketResult(result, analyticId, configAttributes, followedEntityNode, 'Alarm');
            case CONSTANTS.ANALYTIC_RESULT_TYPE.SMS:
                return await this.handleSMSResult(result, analyticId, configAttributes, followedEntityNode);
            case CONSTANTS.ANALYTIC_RESULT_TYPE.LOG:
                console.log(`LOG | ${followedEntityNode.name.get()}: ${configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_RESULT_PARAMETERS][CONSTANTS.ATTRIBUTE_RESULT_NAME]} \t|\t Result : ${result}`);
                return {
                    success: true,
                    resultValue: result,
                    error: '',
                    resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.LOG,
                };
            case CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_MESSAGE:
                return this.handleGChatMessageResult(result, analyticId, configAttributes, followedEntityNode);
            case CONSTANTS.ANALYTIC_RESULT_TYPE.GCHAT_ORGAN_CARD:
                return this.handleGChatOrganCardResult(result, analyticId, configAttributes, followedEntityNode);
            case CONSTANTS.ANALYTIC_RESULT_TYPE.ATTRIBUTE_CREATE_OR_MOD:
                await this.handleAttributeResult(result, followedEntityNode, configAttributes);
                return {
                    success: true,
                    resultValue: result,
                    error: '',
                    resultType: CONSTANTS.ANALYTIC_RESULT_TYPE.ATTRIBUTE_CREATE_OR_MOD,
                };
            default:
                return { success: false, error: 'Result type not recognized' };
        }
    }
    // #region Private methods
    /**
     * Gets the ticket context that has the corresponding contextId
     *
     * @param {string} contextId
     * @return {*}
     */
    getTicketContext(contextId) {
        const contexts = spinal_env_viewer_graph_service_1.SpinalGraphService.getContextWithType('SpinalSystemServiceTicket');
        const context = contexts.find((ctx) => {
            return ctx.info.id.get() == contextId;
        });
        return context;
    }
    /**
     * Gets the ticket process that has the corresponding processId in the context that has the corresponding contextId
     *
     * @param {string} contextId
     * @param {string} processId
     * @return {*}
     */
    async getTicketProcess(contextId, processId) {
        const processes = await spinal_env_viewer_graph_service_1.SpinalGraphService.getChildrenInContext(contextId, contextId);
        const process = processes.find((process) => {
            return process.id.get() == processId;
        });
        return process;
    }
    /**
     * Checks if an alarm is already declared in the context and process.
     *
     * @param {string} nodeId
     * @param {string} contextId
     * @param {string} processId
     * @param {string} ticketName
     * @return {*}
     */
    async alarmAlreadyDeclared(nodeId, contextId, processId, ticketName) {
        //SpinalNode
        const tickets = await spinal_service_ticket_1.spinalServiceTicket.getAlarmsFromNode(nodeId);
        const found = tickets.find((ticket) => {
            return (contextId == ticket.contextId &&
                processId == ticket.processId &&
                ticket.name == ticketName);
        });
        return found;
    }
    async addTicketAlarm(ticketInfos, configAttributes, analyticContextId, outputNodeId, entityNodeId, ticketType) {
        const localizationInfo = configAttributes[CONSTANTS.CATEGORY_ATTRIBUTE_TICKET_LOCALIZATION_PARAMETERS];
        const contextId = localizationInfo[CONSTANTS.ATTRIBUTE_TICKET_CONTEXT_ID];
        const processId = localizationInfo[CONSTANTS.ATTRIBUTE_TICKET_PROCESS_ID];
        const context = this.getTicketContext(contextId);
        const process = await this.getTicketProcess(context.info.id.get(), processId);
        const alreadyDeclared = await this.alarmAlreadyDeclared(entityNodeId, contextId, processId, ticketInfos.name);
        if (alreadyDeclared) {
            //just update the ticket
            const firstStep = await spinal_service_ticket_1.serviceTicketPersonalized.getFirstStep(processId, contextId);
            console.log('update ticket ' + ticketInfos.name);
            const declaredTicketNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(alreadyDeclared.id);
            if (declaredTicketNode.info.stepId.get() == firstStep) {
                const attr = await spinal_env_viewer_plugin_documentation_service_1.attributeService.findOneAttributeInCategory(declaredTicketNode, 'default', 'Occurrence number');
                if (attr != -1) {
                    // found the attribute
                    const value = attr.value.get();
                    const str = value.toString();
                    const newValueInt = parseInt(str) + 1;
                    await spinal_env_viewer_plugin_documentation_service_1.attributeService.updateAttribute(declaredTicketNode, 'default', 'Occurrence number', { value: newValueInt.toString() });
                    await this.updateEndpointOccurenceNumber(declaredTicketNode, newValueInt);
                }
            }
            else {
                // move the ticket to the first step and reset the occurrence number
                await spinal_service_ticket_1.serviceTicketPersonalized.moveTicket(declaredTicketNode.info.id.get(), declaredTicketNode.info.stepId.get(), firstStep, contextId);
                await spinal_env_viewer_plugin_documentation_service_1.attributeService.updateAttribute(declaredTicketNode, 'default', 'Occurrence number', { value: '1' });
                await this.updateEndpointOccurenceNumber(declaredTicketNode, 1);
                console.log(`${ticketInfos.name} has been re-triggered and moved back to the first step`);
            }
        }
        else {
            console.log('create ticket ' + ticketInfos.name);
            if (process) {
                try {
                    const ticketId = await spinal_service_ticket_1.spinalServiceTicket.addTicket(ticketInfos, process.id.get(), context.info.id.get(), entityNodeId, ticketType);
                    // if (ticketId instanceof Error) return;
                    if (ticketType == 'Alarm') {
                        spinal_env_viewer_graph_service_1.SpinalGraphService.addChildInContext(outputNodeId, ticketId, analyticContextId, spinal_service_ticket_1.ALARM_RELATION_NAME, spinal_service_ticket_1.TICKET_RELATION_TYPE);
                    }
                    else {
                        spinal_env_viewer_graph_service_1.SpinalGraphService.addChildInContext(outputNodeId, ticketId, analyticContextId, spinal_service_ticket_1.TICKET_RELATION_NAME, spinal_service_ticket_1.TICKET_RELATION_TYPE);
                    }
                    if (typeof ticketId === 'string') {
                        const declaredTicketNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(ticketId);
                        await spinal_env_viewer_plugin_documentation_service_1.attributeService.updateAttribute(declaredTicketNode, 'default', 'Occurrence number', { value: '1' });
                        const endpoint = new InputDataEndpoint_1.InputDataEndpoint('Occurence number', 1, '', spinal_model_bmsnetwork_1.InputDataEndpointDataType.Integer, spinal_model_bmsnetwork_1.InputDataEndpointType.Alarm);
                        const res = new spinal_model_bmsnetwork_1.SpinalBmsEndpoint(endpoint.name, endpoint.path, endpoint.currentValue, endpoint.unit, spinal_model_bmsnetwork_1.InputDataEndpointDataType[endpoint.dataType], spinal_model_bmsnetwork_1.InputDataEndpointType[endpoint.type], endpoint.id);
                        const childId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({ type: spinal_model_bmsnetwork_1.SpinalBmsEndpoint.nodeTypeName, name: endpoint.name }, res);
                        spinal_env_viewer_graph_service_1.SpinalGraphService.addChild(ticketId, childId, spinal_model_bmsnetwork_1.SpinalBmsEndpoint.relationName, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
                        await this.spinalServiceTimeseries.getOrCreateTimeSeries(childId);
                        await this.spinalServiceTimeseries.pushFromEndpoint(childId, 1);
                    }
                }
                catch (error) {
                    console.log('Ticket creation failed');
                }
            }
        }
    }
    async updateEndpointOccurenceNumber(ticketNode, newValue) {
        const endpoints = await ticketNode.getChildren('hasBmsEndpoint');
        endpoints.map(async (endpoint) => {
            var _a;
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(endpoint);
            if (endpoint.info.name.get() == 'Occurence number') {
                this.spinalServiceTimeseries.pushFromEndpoint(endpoint.info.id.get(), newValue);
                const element = await ((_a = endpoint.element) === null || _a === void 0 ? void 0 : _a.load());
                element.currentValue.set(newValue);
            }
        });
    }
    async createEndpoint(referenceEpochTime, parentId, endpointName, initialValue, unit, maxDays) {
        const endpoint = new InputDataEndpoint_1.InputDataEndpoint(endpointName, initialValue, unit !== null && unit !== void 0 ? unit : '', spinal_model_bmsnetwork_1.InputDataEndpointDataType.Integer, spinal_model_bmsnetwork_1.InputDataEndpointType.Other);
        const res = new spinal_model_bmsnetwork_1.SpinalBmsEndpoint(endpoint.name, endpoint.path, endpoint.currentValue, endpoint.unit, spinal_model_bmsnetwork_1.InputDataEndpointDataType[endpoint.dataType], spinal_model_bmsnetwork_1.InputDataEndpointType[endpoint.type], endpoint.id);
        const childId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode({ type: spinal_model_bmsnetwork_1.SpinalBmsEndpoint.nodeTypeName, name: endpoint.name }, res);
        spinal_env_viewer_graph_service_1.SpinalGraphService.addChild(parentId, childId, spinal_model_bmsnetwork_1.SpinalBmsEndpoint.relationName, spinal_env_viewer_graph_service_1.SPINAL_RELATION_PTR_LST_TYPE);
        await this.spinalServiceTimeseries.getOrCreateTimeSeries(childId);
        await this.spinalServiceTimeseries.insertFromEndpoint(childId, initialValue, referenceEpochTime);
        const realNode = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(childId);
        await spinal_env_viewer_plugin_documentation_service_1.attributeService.updateAttribute(realNode, 'default', 'timeSeries maxDay', { value: maxDays });
        return spinal_env_viewer_graph_service_1.SpinalGraphService.getInfo(childId);
    }
}
exports.default = AnalyticOutputManagerService;
//# sourceMappingURL=AnalyticOutputManagerService.js.map