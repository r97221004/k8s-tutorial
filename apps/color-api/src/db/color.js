const mongoose = require('mongoose');
const utils = require('../utils');

// What one stored color looks like: a key you choose, like 'primary', and a color, like 'red'.
const colorSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: String, required: true },
});

// The model: the schema, bound to the 'colors' collection.
const Color = mongoose.model('Color', colorSchema);

// Save a color under a key: update it if the key exists, create it if not.
const saveColor = async ({ key, value }) => {
  let color = await Color.findOne({ key });

  if (color) {
    color.value = value;
  } else {
    color = new Color({ key, value });
  }

  await color.save();
};

// Every stored color.
const getColors = async () => Color.find();

// The color stored under key, if there's a key and a color under it.
// Otherwise, the configured color, as before: the file, then COLOR, then blue.
const getColor = async ({ key }) => {
  // Only a plain string: ?colorKey[$ne]=x would otherwise arrive as { $ne: 'x' }, a query operator.
  if (typeof key === 'string' && key) {
    const color = await Color.findOne({ key });

    if (color) {
      return color.value;
    }
  }

  return utils.getColor();
};

module.exports = {
  saveColor,
  getColor,
  getColors,
};
