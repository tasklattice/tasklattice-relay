#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

const values = parse(readFileSync(new URL("../charts/tali-relay/values.yaml", import.meta.url), "utf8"));
const devValues = parse(readFileSync(new URL("../charts/tali-relay/values-dev.yaml", import.meta.url), "utf8"));
const { repository, tag } = values.images.litellm;
const publishedImage = `${values.global.imageRegistry}/${repository}:${tag}`;
const devImage = `${devValues.global.imageRegistry}/${repository}:${devValues.images.litellm.tag}`;

if (process.argv.includes("--print")) {
  console.log(devImage);
} else {
  const cached = process.argv.includes("--prefer-local")
    && spawnSync("docker", ["image", "inspect", publishedImage], { stdio: "ignore" }).status === 0;
  if (!cached) {
    execFileSync("docker", ["pull", publishedImage], { stdio: "inherit" });
  }
  execFileSync("docker", ["image", "tag", publishedImage, devImage], { stdio: "inherit" });
}
