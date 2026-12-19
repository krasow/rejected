export default function (eleventyConfig) {
  // Copy the browser script and stylesheet to the output as-is.
  eleventyConfig.addPassthroughCopy("src/app.js");
  eleventyConfig.addPassthroughCopy("src/style.css");

  // Rebuild when a conference file changes during `npm start`.
  eleventyConfig.addWatchTarget("conferences/");

  return {
    dir: {
      input: "src",
      output: "_site",
    },
  };
}
