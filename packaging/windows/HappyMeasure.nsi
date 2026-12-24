Unicode true
RequestExecutionLevel user
CRCCheck force
AllowSkipFiles off
SetCompressor /SOLID lzma
Name "HappyMeasure ${APP_VERSION}"
OutFile "${OUTPUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\HappyMeasure"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "${CLEANUP}"

!define ARP "Software\Microsoft\Windows\CurrentVersion\Uninstall\HappyMeasure"
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_WELCOMEPAGE_TEXT "Install HappyMeasure ${APP_VERSION} for this user.$\r$\n$\r$\nClose HappyMeasure first. Installation requires Windows x64 and the Microsoft Edge WebView2 Runtime.$\r$\n$\r$\nInstall folder  $INSTDIR"
!define MUI_FINISHPAGE_RUN "$INSTDIR\HappyMeasure.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Create a desktop shortcut"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Update
Var Quiet
Var LockHandle
Var Stage
Var OldVersion
Var CleanRoot

!macro Init
    SetShellVarContext current
    SetRegView 64
    ; Never take the replacement or uninstall path from /D, _?= or the registry.
    StrCpy $INSTDIR "$LOCALAPPDATA\Programs\HappyMeasure"
    StrCpy $Update 0
    StrCpy $Quiet 0
    IfSilent 0 +2
    StrCpy $Quiet 1
!macroend

Function .onInit
    !insertmacro Init
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/UPDATE" $R1
    ${IfNot} ${Errors}
        StrCpy $Update 1
        SetSilent silent
    ${EndIf}
FunctionEnd

Function un.onInit
    !insertmacro Init
FunctionEnd

Function DesktopShortcut
    CreateShortcut "$DESKTOP\HappyMeasure.lnk" "$INSTDIR\HappyMeasure.exe"
    WriteRegDWORD HKCU "${ARP}" "DesktopShortcut" 1
FunctionEnd

!macro Fail Message
    ${If} $Quiet = 0
        MessageBox MB_ICONSTOP|MB_OK "${Message}"
    ${EndIf}
    SetErrorLevel 1
    Quit
!macroend

; Refuse to traverse an existing junction, directory symlink or mount point.
!macro CheckDirectory Path Failure
    System::Call 'kernel32::GetFileAttributesW(w "${Path}") i .r0'
    ${If} $0 <> -1
        IntOp $0 $0 & 0x400
        ${If} $0 != 0
            Goto ${Failure}
        ${EndIf}
    ${EndIf}
!macroend

!macro RequireClosed File
    ${If} ${FileExists} "$INSTDIR\${File}"
        System::Call 'kernel32::CreateFileW(w "$INSTDIR\${File}", i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .r0'
        ${If} $0 = -1
            Goto busy
        ${EndIf}
        System::Call 'kernel32::CloseHandle(p r0)'
    ${EndIf}
!macroend

!macro SharedFunctions Prefix
Function ${Prefix}Prepare
    ${IfNot} ${RunningX64}
        !insertmacro Fail "HappyMeasure requires 64-bit Windows."
    ${EndIf}
    !insertmacro CheckDirectory "$LOCALAPPDATA\Programs" unsafe
    CreateDirectory "$LOCALAPPDATA\Programs"
    ; CREATE_NEW and FILE_FLAG_DELETE_ON_CLOSE. Hold exclusively until setup ends.
    System::Call 'kernel32::CreateFileW(w "$INSTDIR.installing", i 0x40000000, i 0, p 0, i 1, i 0x04000000, p 0) p .r0'
    ${If} $0 = -1
        !insertmacro Fail "Cannot reserve the program directory. Check for another installer."
    ${EndIf}
    StrCpy $LockHandle $0
    !insertmacro CheckDirectory "$INSTDIR" unsafe
    StrCpy $OldVersion ""
    ${If} ${FileExists} "$INSTDIR\*.*"
        ReadRegStr $0 HKCU "${ARP}" "InstallLocation"
        ReadRegStr $OldVersion HKCU "${ARP}" "DisplayVersion"
        StrCmp $0 "$INSTDIR" 0 unsafe
        StrCmp $OldVersion "" unsafe
        ClearErrors
        FileOpen $1 "$INSTDIR\installed.flag" r
        IfErrors unsafe
        FileRead $1 $0
        FileClose $1
        StrCpy $0 $0 12
        StrCmp $0 "HappyMeasure" 0 unsafe
        StrCpy $CleanRoot "$INSTDIR"
        !insertmacro CheckPayloadDirectories
        ; The original process can still be exiting on /UPDATE. Do not terminate it.
        StrCpy $2 120
        retry:
        !insertmacro RequireClosed "HappyMeasure.exe"
        !insertmacro RequireClosed "HappyMeasure.Engine.exe"
        Return
        busy:
        ${If} $Update = 1
        ${AndIf} $2 > 0
            IntOp $2 $2 - 1
            Sleep 250
            Goto retry
        ${EndIf}
        !insertmacro Fail "Close HappyMeasure and its measurement engine before continuing."
    ${EndIf}
    Return
    unsafe:
    !insertmacro Fail "Cannot verify the HappyMeasure installation folder. No files were replaced."
FunctionEnd

Function ${Prefix}RemovePayload
    !insertmacro CheckDirectory "$CleanRoot" unsafe
    !insertmacro CheckPayloadDirectories
    !insertmacro DeletePayload
    Delete "$CleanRoot\installed.flag"
    Delete "$CleanRoot\Uninstall.exe"
    RMDir "$CleanRoot"
    Return
    unsafe:
    !insertmacro Fail "Cleanup stopped because a package directory is a link. Inspect $CleanRoot."
FunctionEnd
!macroend

!insertmacro SharedFunctions ""
!insertmacro SharedFunctions "un."

Function Register
    WriteRegStr HKCU "${ARP}" "DisplayName" "HappyMeasure"
    WriteRegStr HKCU "${ARP}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${ARP}" "DisplayIcon" "$INSTDIR\HappyMeasure.exe"
    WriteRegStr HKCU "${ARP}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${ARP}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${ARP}" "NoModify" 1
    WriteRegDWORD HKCU "${ARP}" "NoRepair" 1
    WriteRegStr HKCU "${ARP}" "DisplayVersion" "${APP_VERSION}"
    SetOutPath "$INSTDIR"
    CreateShortcut "$SMPROGRAMS\HappyMeasure.lnk" "$INSTDIR\HappyMeasure.exe"
    SetOutPath "$TEMP"
FunctionEnd

Section "HappyMeasure"
    Call Prepare
    ${If} $Update = 1
    ${AndIf} $OldVersion == ""
        !insertmacro Fail "The installed copy could not be found. Run setup manually."
    ${EndIf}

    ; Build a complete sibling on the same volume before touching the old copy.
    ClearErrors
    GetTempFileName $Stage "$LOCALAPPDATA\Programs"
    IfErrors failed
    Delete "$Stage"
    System::Call 'kernel32::CreateDirectoryW(w "$Stage", p 0) i .r0'
    IntCmp $0 0 failed
    ClearErrors
    SetOutPath "$Stage\new"
    IfErrors failed
    File /r "${SOURCE_DIR}\*"
    WriteUninstaller "$Stage\new\Uninstall.exe"
    IfErrors failed
    FileOpen $1 "$Stage\new\installed.flag" w
    IfErrors failed
    FileWrite $1 "HappyMeasure$\r$\n${APP_VERSION}$\r$\n"
    FileClose $1
    SetOutPath "$TEMP"
    IfErrors failed

    ${If} $OldVersion != ""
        Rename "$INSTDIR" "$Stage\previous"
        IfErrors failed
    ${EndIf}
    Rename "$Stage\new" "$INSTDIR"
    IfErrors restore
    ClearErrors
    Call Register
    IfErrors rollback

    ${If} $OldVersion != ""
        StrCpy $CleanRoot "$Stage\previous"
        Call RemovePayload
    ${EndIf}
    RMDir "$Stage"
    StrCpy $0 $LockHandle
    System::Call 'kernel32::CloseHandle(p r0)'
    SetOutPath "$INSTDIR"
    ${If} $Update = 1
    ${AndIf} $Quiet = 0
        ClearErrors
        Exec '"$INSTDIR\HappyMeasure.exe"'
        IfErrors 0 +2
        MessageBox MB_OK "Update installed. Open HappyMeasure from the Start menu."
    ${EndIf}
    SetErrorLevel 0
    Goto done

    rollback:
    ClearErrors
    Rename "$INSTDIR" "$Stage\new"
    IfErrors rescue
    ${If} $OldVersion == ""
        DeleteRegKey HKCU "${ARP}"
        Delete "$SMPROGRAMS\HappyMeasure.lnk"
    ${Else}
        WriteRegStr HKCU "${ARP}" "DisplayVersion" "$OldVersion"
    ${EndIf}
    restore:
    ${If} $OldVersion != ""
        ClearErrors
        Rename "$Stage\previous" "$INSTDIR"
        IfErrors rescue
    ${EndIf}
    failed:
    !insertmacro Fail "Installation failed. Your previous version was not replaced."
    rescue:
    !insertmacro Fail "Windows blocked rollback. The previous installation is in $Stage\previous."
    done:
SectionEnd

Section "Uninstall"
    Call un.Prepare
    ${If} $OldVersion == ""
        !insertmacro Fail "No verified installation found."
    ${EndIf}
    SetOutPath "$TEMP"
    StrCpy $CleanRoot "$INSTDIR"
    Call un.RemovePayload
    ReadRegDWORD $0 HKCU "${ARP}" "DesktopShortcut"
    ${If} $0 = 1
        Delete "$DESKTOP\HappyMeasure.lnk"
    ${EndIf}
    Delete "$SMPROGRAMS\HappyMeasure.lnk"
    DeleteRegKey HKCU "${ARP}"
    SetErrorLevel 0
SectionEnd
