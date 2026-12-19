// Category keys and display names, from conferences/categories.yaml.

import fs from "node:fs";
import * as yaml from "js-yaml";

export default function () {
  return yaml.load(fs.readFileSync("conferences/categories.yaml", "utf8"));
}
