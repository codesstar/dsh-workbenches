#define Product "DSH Desktop Preview"
#define Launcher "DSH Desktop Preview.exe"
[Setup]
AppId=io.github.codesstar.dsh-desktop-preview
AppName={#Product}
AppPublisher=codesstar
AppPublisherURL=https://github.com/codesstar/dsh-workbenches
AppVersion=0.15.{#Release}
VersionInfoVersion=0.15.{#Release}.0
DefaultDirName={localappdata}\Programs\DSH Desktop Preview
DefaultGroupName={#Product}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=..\..\build\icon.ico
UninstallDisplayIcon={app}\{#Launcher}
OutputDir={#Destination}
OutputBaseFilename={#Filename}
DisableProgramGroupPage=yes
DisableDirPage=yes
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
[Files]
Source: "{#Input}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\{#Product}"; Filename: "{app}\{#Launcher}"
Name: "{userdesktop}\{#Product}"; Filename: "{app}\{#Launcher}"
[Run]
Filename: "{app}\{#Launcher}"; Description: "{cm:LaunchProgram,{#Product}}"; Flags: nowait postinstall skipifsilent
