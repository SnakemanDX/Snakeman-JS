// Standalone IIFE: the list engine (sdx-list + sdx-load + sdx-export).
// One bundle covers the whole Lane D story: bind/filter/sort/paginate/search
// any source, break the 100-item limit, export the view as CSV.
// CDN target: dist/modules/supa-list.iife.min.js
import { boot } from './_bootstrap.js';
import '../../modules/sdx-list.js';
import '../../modules/sdx-load.js';
import '../../modules/sdx-export.js';
boot();
