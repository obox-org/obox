; obox Windows NSIS custom installer / uninstaller hooks
; 1. Registers/removes per-user `obox://` custom URL protocol handler in HKCU\Software\Classes\obox
; 2. Displays a confirmation dialog asking the user whether to continue uninstalling obox.

!macro customInstall
  WriteRegStr HKCU "Software\Classes\obox" "" "URL:obox Protocol"
  WriteRegStr HKCU "Software\Classes\obox" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\obox\DefaultIcon" "" "$INSTDIR\obox.exe,0"
  WriteRegStr HKCU "Software\Classes\obox\shell\open\command" "" '"$INSTDIR\obox.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\.oix" "" "obox.oix"
  WriteRegStr HKCU "Software\Classes\.oix" "Content Type" "application/x-obox-extension"
  WriteRegStr HKCU "Software\Classes\obox.oix" "" "obox Extension Package"
  WriteRegStr HKCU "Software\Classes\obox.oix\DefaultIcon" "" "$INSTDIR\obox.exe,0"
  WriteRegStr HKCU "Software\Classes\obox.oix\shell\open\command" "" '"$INSTDIR\obox.exe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\obox"
  DeleteRegKey HKCU "Software\Classes\.oix"
  DeleteRegKey HKCU "Software\Classes\obox.oix"
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    StrCmp $LANGUAGE 2052 0 +3
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "确定要卸载 obox 吗？点击「是」继续卸载，点击「否」取消。" IDYES +2
      Abort
      Goto _obox_uninit_done
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Are you sure you want to uninstall obox? Click Yes to continue or No to cancel." IDYES +2
    Abort
    _obox_uninit_done:
  ${EndIf}
!macroend
