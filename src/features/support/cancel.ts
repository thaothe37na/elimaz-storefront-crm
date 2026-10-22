import { commerceRequest } from "../commerce/client";
import { serviceRequestSchema } from "./contracts";
/** Customer cancel while the case is still RECEIVED (spec 22/Q06). Route served by commerce http. */
export function cancelServiceRequest(ref: string) {
	return commerceRequest(
		"service-requests/" + encodeURIComponent(ref) + "/cancel",
		serviceRequestSchema,
		{ method: "POST", body: {} },
	);
}
