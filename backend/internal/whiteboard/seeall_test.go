package whiteboard

import "nvm-internal/internal/access"

// seeAll: pelaku yang melihat semua papan, untuk test lama yang tidak menguji aturan lihat revisi 68.
var seeAll = Actor{Sub: access.Subject{Role: access.RoleDireksi}}
