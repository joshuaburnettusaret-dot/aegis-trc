import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Users, Shield, Key, Settings, UserPlus, Edit, Trash2, AlertTriangle, RotateCcw } from 'lucide-react';
import { User, UserRole, ROLE_PERMISSIONS, JWT_SCOPES } from '@/types/auth';
import { toast } from 'sonner';

interface TenantConfig {
  defaultRole: UserRole;
  sessionTimeout: number;
  mfaRequired: 'disabled' | 'optional' | 'required';
}

const DEFAULT_CONFIG: TenantConfig = {
  defaultRole: 'Read_Only',
  sessionTimeout: 60,
  mfaRequired: 'required'
};

export function TenantAccessControl() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState<{
    username: string;
    email: string;
    role: UserRole;
  }>({
    username: '',
    email: '',
    role: 'Read_Only'
  });

  // Configuration state
  const [tenantConfig, setTenantConfig] = useState<TenantConfig>(DEFAULT_CONFIG);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Mock current user for demo
  const currentUser: User = {
    id: 'usr_001',
    username: 'Demo CISO',
    email: 'ciso@company.com',
    tenant_id: 'tenant_001',
    role: 'CISO',
    permissions: ROLE_PERMISSIONS.CISO,
    jwt_scopes: JWT_SCOPES.CISO,
    created_at: new Date().toISOString()
  };

  useEffect(() => {
    loadUsers();
    loadTenantConfig();
  }, []);

  const loadUsers = async () => {
    try {
      setLoading(true);
      // Mock data for demonstration
      const mockUsers: User[] = [
        {
          id: 'usr_001',
          username: 'John Smith',
          email: 'john.smith@company.com',
          tenant_id: 'tenant_001',
          role: 'CISO',
          permissions: ROLE_PERMISSIONS.CISO,
          jwt_scopes: JWT_SCOPES.CISO,
          created_at: '2024-01-15T10:00:00Z'
        },
        {
          id: 'usr_002',
          username: 'Sarah Johnson',
          email: 'sarah.johnson@company.com',
          tenant_id: 'tenant_001',
          role: 'Security_Analyst',
          permissions: ROLE_PERMISSIONS.Security_Analyst,
          jwt_scopes: JWT_SCOPES.Security_Analyst,
          created_at: '2024-01-20T14:30:00Z'
        },
        {
          id: 'usr_003',
          username: 'Mike Davis',
          email: 'mike.davis@company.com',
          tenant_id: 'tenant_001',
          role: 'IT_Admin',
          permissions: ROLE_PERMISSIONS.IT_Admin,
          jwt_scopes: JWT_SCOPES.IT_Admin,
          created_at: '2024-02-01T09:15:00Z'
        }
      ];
      setUsers(mockUsers);
    } catch {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  const loadTenantConfig = async () => {
    // Simulate loading saved configuration from backend
    // In production, this would fetch from an API
    const savedConfig = localStorage.getItem('tenant_config');
    if (savedConfig) {
      setTenantConfig(JSON.parse(savedConfig));
    }
  };

  const roleColors: Record<UserRole, string> = {
    CISO: 'bg-purple-500/20 text-purple-400 border-purple-500',
    Security_Analyst: 'bg-blue-500/20 text-blue-400 border-blue-500',
    IT_Admin: 'bg-green-500/20 text-green-400 border-green-500',
    Auditor: 'bg-yellow-500/20 text-yellow-400 border-yellow-500',
    Read_Only: 'bg-slate-500/20 text-slate-400 border-slate-500'
  };

  const getRoleColor = (role: string): string => {
    return roleColors[role as UserRole] || 'bg-slate-500/20 text-slate-400 border-slate-500';
  };

  const isValidUserRole = (role: string): role is UserRole => {
    return ['CISO', 'Security_Analyst', 'IT_Admin', 'Auditor', 'Read_Only'].includes(role);
  };

  const handleConfigChange = (field: keyof TenantConfig, value: any) => {
    setTenantConfig(prev => ({ ...prev, [field]: value }));
    setHasUnsavedChanges(true);
  };

  const handleResetToDefaults = () => {
    setResetDialogOpen(true);
  };

  const handleConfirmReset = () => {
    toast.info('Resetting configuration...', {
      description: 'Restoring default tenant settings'
    });

    setTimeout(() => {
      setTenantConfig(DEFAULT_CONFIG);
      setHasUnsavedChanges(false);
      
      const auditLog = {
        action: 'config_reset',
        tenantId: currentUser.tenant_id,
        previousConfig: tenantConfig,
        newConfig: DEFAULT_CONFIG,
        resetBy: currentUser.id,
        timestamp: new Date().toISOString()
      };

      console.log('Configuration reset audit log:', auditLog);

      toast.success('Configuration Reset Successfully', {
        description: 'All settings have been restored to default values'
      });

      setResetDialogOpen(false);
    }, 1000);
  };

  const handleSaveConfiguration = () => {
    // Validate configuration
    if (tenantConfig.sessionTimeout < 5 || tenantConfig.sessionTimeout > 1440) {
      toast.error('Invalid session timeout', {
        description: 'Session timeout must be between 5 and 1440 minutes'
      });
      return;
    }

    toast.info('Saving configuration...', {
      description: 'Updating tenant access control settings'
    });

    setTimeout(() => {
      // Save to localStorage (in production, this would be an API call)
      localStorage.setItem('tenant_config', JSON.stringify(tenantConfig));

      const auditLog = {
        action: 'config_updated',
        tenantId: currentUser.tenant_id,
        configuration: tenantConfig,
        updatedBy: currentUser.id,
        timestamp: new Date().toISOString(),
        changes: {
          defaultRole: tenantConfig.defaultRole,
          sessionTimeout: tenantConfig.sessionTimeout,
          mfaRequired: tenantConfig.mfaRequired
        }
      };

      console.log('Configuration save audit log:', auditLog);

      setHasUnsavedChanges(false);

      toast.success('Configuration Saved Successfully', {
        description: 'Tenant settings have been updated and applied'
      });
    }, 1500);
  };

  const handleAddUser = () => {
    toast.info('Add user functionality would open a modal/form');
  };

  const handleEditUser = (userId: string) => {
    const user = users.find(u => u.id === userId);
    if (!user) return;

    setSelectedUser(user);
    
    // Ensure the role is a valid UserRole
    const userRole = isValidUserRole(user.role) ? user.role : 'Read_Only';
    
    setEditForm({
      username: user.username,
      email: user.email,
      role: userRole
    });
    setEditDialogOpen(true);
  };

  const handleSaveEdit = () => {
    if (!selectedUser) return;

    // Validate form
    if (!editForm.username.trim() || !editForm.email.trim() || !editForm.role) {
      toast.error('Please fill in all required fields');
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(editForm.email)) {
      toast.error('Please enter a valid email address');
      return;
    }

    toast.info('Saving user changes...', {
      description: 'Updating user profile and permissions'
    });

    // Simulate API call
    setTimeout(() => {
      const updatedUsers = users.map(user => {
        if (user.id === selectedUser.id) {
          return {
            ...user,
            username: editForm.username,
            email: editForm.email,
            role: editForm.role,
            permissions: ROLE_PERMISSIONS[editForm.role],
            jwt_scopes: JWT_SCOPES[editForm.role]
          };
        }
        return user;
      });

      setUsers(updatedUsers);

      const auditLog = {
        action: 'user_updated',
        userId: selectedUser.id,
        changes: {
          username: { old: selectedUser.username, new: editForm.username },
          email: { old: selectedUser.email, new: editForm.email },
          role: { old: selectedUser.role, new: editForm.role }
        },
        updatedBy: currentUser.id,
        timestamp: new Date().toISOString(),
        tenantId: selectedUser.tenant_id
      };

      console.log('User edit audit log:', auditLog);

      toast.success('User Updated Successfully', {
        description: `${editForm.username}'s profile and permissions have been updated`
      });

      setEditDialogOpen(false);
      setSelectedUser(null);
    }, 1500);
  };

  const handleDeleteUser = (userId: string) => {
    const user = users.find(u => u.id === userId);
    if (!user) return;

    setSelectedUser(user);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (!selectedUser) return;

    toast.info('Deleting user...', {
      description: 'Removing user access and revoking permissions'
    });

    // Simulate API call
    setTimeout(() => {
      const updatedUsers = users.filter(user => user.id !== selectedUser.id);
      setUsers(updatedUsers);

      const auditLog = {
        action: 'user_deleted',
        userId: selectedUser.id,
        userDetails: {
          username: selectedUser.username,
          email: selectedUser.email,
          role: selectedUser.role
        },
        deletedBy: currentUser.id,
        timestamp: new Date().toISOString(),
        tenantId: selectedUser.tenant_id,
        reason: 'Manual deletion by administrator'
      };

      console.log('User deletion audit log:', auditLog);

      toast.success('User Deleted Successfully', {
        description: `${selectedUser.username} has been removed from the tenant`
      });

      setDeleteDialogOpen(false);
      setSelectedUser(null);
    }, 1500);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Multi-Tenant Access Control</h2>
          <p className="text-slate-400">Manage user roles, permissions, and JWT scopes with tenant isolation</p>
        </div>
        <div className="flex items-center space-x-4">
          <Badge variant="outline" className="border-green-500 text-green-400">
            <Shield className="h-3 w-3 mr-1" />
            Tenant Isolated
          </Badge>
          <Button onClick={handleAddUser} className="bg-blue-600 hover:bg-blue-700">
            <UserPlus className="h-4 w-4 mr-2" />
            Add User
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <Tabs defaultValue="users" className="space-y-6">
        <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
          <TabsTrigger value="users" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Users & Roles
          </TabsTrigger>
          <TabsTrigger value="permissions" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Permission Matrix
          </TabsTrigger>
          <TabsTrigger value="jwt" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            JWT Scopes
          </TabsTrigger>
          <TabsTrigger value="settings" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            Tenant Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">User Management</CardTitle>
              <CardDescription className="text-slate-400">
                Manage users and their roles within your tenant
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-700">
                      <TableHead className="text-blue-600">User</TableHead>
                      <TableHead className="text-blue-600">Email</TableHead>
                      <TableHead className="text-blue-600">Role</TableHead>
                      <TableHead className="text-blue-600">Permissions</TableHead>
                      <TableHead className="text-blue-600">JWT Scopes</TableHead>
                      <TableHead className="text-blue-600">Created</TableHead>
                      <TableHead className="text-blue-600">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow className="border-slate-700">
                        <TableCell colSpan={7} className="text-center text-slate-400 py-8">
                          Loading users...
                        </TableCell>
                      </TableRow>
                    ) : users.length === 0 ? (
                      <TableRow className="border-slate-700">
                        <TableCell colSpan={7} className="text-center text-slate-400 py-8">
                          No users found
                        </TableCell>
                      </TableRow>
                    ) : (
                      users.map((user) => (
                        <TableRow key={user.id} className="border-slate-700 hover:bg-slate-700/30">
                          <TableCell className="text-blue-600">
                            <div className="flex items-center space-x-2">
                              <Users className="h-4 w-4 text-slate-400" />
                              <span>{user.username}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-blue-600">{user.email}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={getRoleColor(user.role)}>
                              {user.role.replace('_', ' ')}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            <span className="text-sm">{(user.permissions || []).length} permissions</span>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            <span className="text-sm">{(user.jwt_scopes || []).length} scopes</span>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {new Date(user.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            <div className="flex space-x-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleEditUser(user.id)}
                                className="border-slate-600 text-blue-600 hover:bg-slate-700"
                              >
                                <Edit className="h-3 w-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDeleteUser(user.id)}
                                className="border-red-600 text-red-400 hover:bg-red-900/20"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="permissions" className="space-y-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Role Permission Matrix</CardTitle>
              <CardDescription className="text-slate-400">
                View and manage permissions for each role
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {Object.entries(ROLE_PERMISSIONS).map(([role, permissions]) => (
                  <div key={role} className="space-y-3">
                    <div className="flex items-center space-x-3">
                      <Badge variant="outline" className={getRoleColor(role)}>
                        {role.replace('_', ' ')}
                      </Badge>
                      <span className="text-blue-600 text-sm">{permissions.length} permissions</span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 ml-4">
                      {permissions.map((permission, index) => (
                        <div key={index} className="flex items-center space-x-2">
                          <Shield className="h-3 w-3 text-green-400" />
                          <span className="text-blue-600 text-sm">{permission}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="jwt" className="space-y-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">JWT Scope Management</CardTitle>
              <CardDescription className="text-slate-400">
                Manage JWT scopes for API access control
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {Object.entries(JWT_SCOPES).map(([role, scopes]) => (
                  <div key={role} className="space-y-3">
                    <div className="flex items-center space-x-3">
                      <Badge variant="outline" className={getRoleColor(role)}>
                        {role.replace('_', ' ')}
                      </Badge>
                      <span className="text-blue-600 text-sm">{scopes.length} scopes</span>
                    </div>
                    <div className="flex flex-wrap gap-2 ml-4">
                      {scopes.map((scope, index) => (
                        <Badge key={index} variant="secondary" className="bg-blue-500/20 text-blue-400">
                          <Key className="h-3 w-3 mr-1" />
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Tenant Configuration</CardTitle>
              <CardDescription className="text-slate-400">
                Configure tenant-specific access control settings
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Tenant ID</Label>
                    <Input
                      value={currentUser.tenant_id}
                      disabled
                      className="bg-slate-700/50 border-slate-600 text-slate-400"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Default Role for New Users</Label>
                    <Select 
                      value={tenantConfig.defaultRole} 
                      onValueChange={(value) => handleConfigChange('defaultRole', value as UserRole)}
                    >
                      <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-slate-800 border-slate-700">
                        <SelectItem value="Read_Only">Read Only</SelectItem>
                        <SelectItem value="Security_Analyst">Security Analyst</SelectItem>
                        <SelectItem value="IT_Admin">IT Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Session Timeout (minutes)</Label>
                    <Input
                      type="number"
                      value={tenantConfig.sessionTimeout}
                      onChange={(e) => handleConfigChange('sessionTimeout', parseInt(e.target.value) || 60)}
                      min="5"
                      max="1440"
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Multi-Factor Authentication</Label>
                    <Select 
                      value={tenantConfig.mfaRequired} 
                      onValueChange={(value) => handleConfigChange('mfaRequired', value)}
                    >
                      <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-slate-800 border-slate-700">
                        <SelectItem value="disabled">Disabled</SelectItem>
                        <SelectItem value="optional">Optional</SelectItem>
                        <SelectItem value="required">Required</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {hasUnsavedChanges && (
                <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-md p-3">
                  <p className="text-yellow-400 text-sm flex items-center">
                    <AlertTriangle className="h-4 w-4 mr-2" />
                    You have unsaved changes. Click "Save Configuration" to apply them.
                  </p>
                </div>
              )}

              <div className="flex justify-end space-x-4">
                <Button 
                  variant="outline" 
                  onClick={handleResetToDefaults}
                  className="border-slate-600 text-blue-600 hover:bg-slate-700"
                >
                  <RotateCcw className="h-4 w-4 mr-2" />
                  Reset to Defaults
                </Button>
                <Button 
                  onClick={handleSaveConfiguration}
                  className="bg-blue-600 hover:bg-blue-700"
                  disabled={!hasUnsavedChanges}
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Save Configuration
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit User Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription className="text-slate-400">
              Update user information and role assignments
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-username" className="text-blue-600">Username *</Label>
              <Input
                id="edit-username"
                placeholder="Enter username"
                value={editForm.username}
                onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-email" className="text-blue-600">Email *</Label>
              <Input
                id="edit-email"
                type="email"
                placeholder="user@company.com"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-role" className="text-blue-600">Role *</Label>
              <Select value={editForm.role} onValueChange={(value) => setEditForm({ ...editForm, role: value as UserRole })}>
                <SelectTrigger className="bg-slate-700/50 border-slate-600 text-white">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent className="bg-slate-800 border-slate-700">
                  <SelectItem value="CISO">CISO</SelectItem>
                  <SelectItem value="Security_Analyst">Security Analyst</SelectItem>
                  <SelectItem value="IT_Admin">IT Admin</SelectItem>
                  <SelectItem value="Auditor">Auditor</SelectItem>
                  <SelectItem value="Read_Only">Read Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {selectedUser && isValidUserRole(selectedUser.role) && editForm.role !== selectedUser.role && (
              <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-md p-3">
                <p className="text-yellow-400 text-sm flex items-center">
                  <AlertTriangle className="h-4 w-4 mr-2" />
                  Changing role will update user permissions and JWT scopes
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)} className="border-slate-600 text-blue-600 hover:bg-slate-700">
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} className="bg-blue-600 hover:bg-blue-700">
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete User Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center space-x-2 text-red-400">
              <AlertTriangle className="h-5 w-5" />
              <span>Delete User</span>
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              This action cannot be undone. This will permanently delete the user account and revoke all access.
            </DialogDescription>
          </DialogHeader>
          {selectedUser && (
            <div className="space-y-4">
              <div className="bg-red-500/10 border border-red-500/30 rounded-md p-4 space-y-2">
                <p className="text-white font-semibold">User Details:</p>
                <div className="space-y-1 text-sm">
                  <p className="text-blue-600"><span className="text-slate-400">Name:</span> {selectedUser.username}</p>
                  <p className="text-blue-600"><span className="text-slate-400">Email:</span> {selectedUser.email}</p>
                  <p className="text-blue-600"><span className="text-slate-400">Role:</span> {selectedUser.role.replace('_', ' ')}</p>
                  <p className="text-blue-600"><span className="text-slate-400">User ID:</span> {selectedUser.id}</p>
                </div>
              </div>
              <p className="text-slate-400 text-sm">
                Are you sure you want to delete this user? All their permissions will be revoked immediately.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)} className="border-slate-600 text-blue-600 hover:bg-slate-700">
              Cancel
            </Button>
            <Button onClick={handleConfirmDelete} variant="destructive" className="bg-red-600 hover:bg-red-700">
              <Trash2 className="h-4 w-4 mr-2" />
              Delete User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Configuration Dialog */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center space-x-2 text-yellow-400">
              <RotateCcw className="h-5 w-5" />
              <span>Reset to Default Configuration</span>
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              This will restore all tenant settings to their default values.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-md p-4 space-y-2">
              <p className="text-white font-semibold">Default Configuration:</p>
              <div className="space-y-1 text-sm">
                <p className="text-blue-600"><span className="text-slate-400">Default Role:</span> Read Only</p>
                <p className="text-blue-600"><span className="text-slate-400">Session Timeout:</span> 60 minutes</p>
                <p className="text-blue-600"><span className="text-slate-400">MFA:</span> Required</p>
              </div>
            </div>
            <p className="text-slate-400 text-sm">
              Are you sure you want to reset all configuration settings? Any unsaved changes will be lost.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetDialogOpen(false)} className="border-slate-600 text-blue-600 hover:bg-slate-700">
              Cancel
            </Button>
            <Button onClick={handleConfirmReset} className="bg-yellow-600 hover:bg-yellow-700">
              <RotateCcw className="h-4 w-4 mr-2" />
              Reset Configuration
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}