<?php

/**
 * @file
 * Exposes a Difficulty filter on the recipes view, four recipes to a page.
 *
 * No View on a stock Umami site has an exposed filter a visitor can use, so
 * nothing in the examples could show a view filtering, paging and writing both
 * to the URL. The View is the one the Decoupled Drupal mock's overlay was
 * recorded from, in test/.mock-overlays, so the examples see the same recipes
 * page on this backend and on the mock.
 */

use Drupal\Core\Serialization\Yaml;

$file = DRUPAL_ROOT . '/../../../test/.mock-overlays/views.view.recipes.yml';
if (!is_readable($file)) {
  throw new Exception('The recorded recipes view is missing: ' . $file);
}

$recorded = Yaml::decode(file_get_contents($file));
$view = \Drupal::entityTypeManager()->getStorage('view')->load('recipes');
if ($view === NULL) {
  throw new Exception('This site has no recipes view to change.');
}

// The displays alone. The site keeps its own UUID for the view.
$view->set('display', $recorded['display']);
$view->save();
