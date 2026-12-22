// The only place that names concrete features.
import * as singleHomeTab from "./single-home-tab/index.js";
import * as frequentSort from "./frequent-sort/index.js";
import * as folderCollapse from "./folder-collapse/index.js";
import * as search from "./search/index.js";
import { createFeatureRuntime } from "./runtime.js";

export const features = createFeatureRuntime([singleHomeTab, frequentSort, folderCollapse, search]);
