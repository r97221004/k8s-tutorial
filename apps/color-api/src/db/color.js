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
// Returns true if it created a new one, false if it updated one.
const saveColor = async ({ key, value }) => {
  let color = await Color.findOne({ key });
  const created = !color;

  if (color) {
    color.value = value;
  } else {
    color = new Color({ key, value });
  }

  await color.save();
  return created;
};

// Every stored color, as plain { key, value } objects, sorted by key.
const getColors = async () => {
  const colors = await Color.find().sort({ key: 1 });
  return colors.map(({ key, value }) => ({ key, value }));
};

// The color stored under key, or null if there isn't one.
const findColor = async ({ key }) => {
  // Only a plain string: ?colorKey[$ne]=x would otherwise arrive as { $ne: 'x' }, a query operator.
  if (typeof key !== 'string' || !key) {
    return null;
  }

  const color = await Color.findOne({ key });
  return color ? color.value : null;
};

// The color stored under key, if there's a key and a color under it.
// Otherwise, the configured color, as before: the file, then COLOR, then blue.
const getColor = async ({ key }) => {
  const color = await findColor({ key });
  return color || utils.getColor();
};

// Delete the color stored under key. Returns true if there was one to delete.
const deleteColor = async ({ key }) => {
  const result = await Color.deleteOne({ key });
  return result.deletedCount === 1;
};

module.exports = {
  saveColor,
  getColor,
  getColors,
  findColor,
  deleteColor,
};
