# SharePoint client folders (docs/context/notes/sharepoint.md). Ask VCFO reads /Clients/<client>
# as the signed-in person through their Outlook connection. Not secret: a site address and a path.
# The Azure app needs the delegated Files.Read.All and Sites.Read.All permissions (granted
# 24 Nov 2026) before sharepoint_site_url is set, because setting it adds those scopes to connect.

variable "sharepoint_site_url" {
  description = "The SharePoint site that holds the client folders; empty keeps SharePoint off."
  type        = string
  default     = ""
}

variable "sharepoint_clients_path" {
  description = "The clients folder inside the site, library first, for example \"SteadFast/Clients\"."
  type        = string
  default     = "/Clients"
}

# Saving a filing's proof into the client's SharePoint folder (13 Dec 2026). Turn on only after the
# Azure app registration has the delegated Files.ReadWrite.All permission (and admin consent where
# the tenant asks for it), because turning it on adds that scope to connect.
variable "sharepoint_write_enabled" {
  description = "Save uploaded filing proofs into the client's SharePoint folder as well."
  type        = bool
  default     = false
}

locals {
  sharepoint_env = var.sharepoint_site_url == "" ? {} : {
    SHAREPOINT_SITE_URL      = var.sharepoint_site_url
    SHAREPOINT_CLIENTS_PATH  = var.sharepoint_clients_path
    SHAREPOINT_WRITE_ENABLED = var.sharepoint_write_enabled ? "true" : "false"
  }
}
