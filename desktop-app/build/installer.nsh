!macro customInstall
  FileOpen $0 "$INSTDIR\enterprise-site-source" w
  IfErrors +3
  FileWrite $0 "$EXEFILE"
  FileClose $0
!macroend

!macro customUnInstall
  Delete "$INSTDIR\enterprise-site-source"
!macroend
