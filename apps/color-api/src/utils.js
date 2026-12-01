const fs = require('node:fs');
const os = require('node:os');

// The color: from the file at COLOR_CONFIG_PATH if it has one, else from COLOR, else blue.
// The file is read on every request, so a change to it shows up without a restart.
const getColor = () => {
  const filePath = process.env.COLOR_CONFIG_PATH;
  if (filePath) {
    try {
      const colorFromFile = fs.readFileSync(filePath, 'utf8').trim();
      if (colorFromFile) {
        return colorFromFile;
      }
    } catch (error) {
      console.error(`Failed to read contents of ${filePath}: ${error.message}`);
    }
  }
  return process.env.COLOR || 'blue';
};

// In a Pod, the Pod's name; in a plain container, the container's ID.
const getHostname = () => os.hostname();

module.exports = {
  getColor,
  getHostname,
};
