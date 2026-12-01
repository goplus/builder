# Page conventions

Use `.vue` files under `pages/` for components registered in the XBuilder router, including layouts for nested routes. Keep related route entries near each other so they are easy to find from their URLs. For example, the project details, Start and Playground pages live together in `pages/community/`. The router defines their layouts independently of their file locations.

When a page needs a separate child view, place it in the corresponding feature directory under `gui/src/components/`, even if only that page uses it. For example, `pages/community/project-details.vue` owns the project route and selects `CourseDetails` or `GameDetails` from `components/community/project/`.
